using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using KidsSafeDesktop.Helpers;
using Microsoft.Maui.Storage;

namespace KidsSafeDesktop.Services;

/// <summary>
/// 语音包仓库：负责「本地有没有、缺哪几条、怎么补齐」。
///
/// 三层来源，按顺序兜：
/// 1. **内置冷启动包**（`Resources/Raw/voiceguide/`，约 24 条）：随安装包发布，
///    保证第一次开机、还没连网时就有一声「儿童桌面」——视障孩子开机后一片死寂是最糟的体验；
/// 2. **服务端语音包**（`/api/voicepack/manifest`）：全量 225 条，后台增量下载，
///    文案改了随时能更新，不用发版；
/// 3. **设备 TTS**：语音包里没有的 key，交给系统朗读（见 <see cref="VoiceGuide"/>）。
///
/// 下载策略是「按需补齐」而不是「整包覆盖」：manifest 里每条带 sha1 前 12 位，
/// 只下本地缺失或不一致的，改一句文案只重下 20 KB。中断后下次接着补，不会从头再来。
/// </summary>
public interface IVoicePackStore
{
    /// <summary>本地至少有一条可用音频。</summary>
    bool Ready { get; }

    /// <summary>本地清单版本号（与服务端对齐后相同）。</summary>
    int Version { get; }

    /// <summary>本地可用条数。</summary>
    int Count { get; }

    /// <summary>服务端是否有语音包（拉过一次清单后才有意义）。</summary>
    bool RemoteAvailable { get; }

    /// <summary>
    /// 是否真的向服务端发过请求。
    ///
    /// 用来区分「没查过」和「查了但连不上」：<c>RemoteAvailable == false</c> 在两种情况下都成立，
    /// 而界面上这两件事该说的话完全不同 —— 开关没开时说「连不上服务器」是在冤枉网络。
    /// </summary>
    bool Probed { get; }

    /// <summary>最近一次同步失败原因，成功时为 null。</summary>
    string? LastSyncError { get; }

    /// <summary>加载清单（含首次解包）。可重复调用，内部只做一次。</summary>
    Task<bool> EnsureAsync();

    /// <summary>
    /// 与服务端比对版本并补齐差异文件。任何失败都只记日志，不抛异常。
    /// </summary>
    /// <param name="force">
    /// 家长手动点「检查语音包更新」时传 true：跳过「总开关关着就不联网」这条前置判断。
    /// 点按钮本身就是明确意图，此时连一次服务器既合理，也是家长验证网络通不通的唯一手段。
    /// </param>
    /// <param name="ct">取消令牌。</param>
    Task<bool> SyncAsync(bool force = false, CancellationToken ct = default);

    /// <summary>取某条音频的本地绝对路径；没有返回 null。</summary>
    string? PathOf(string key);

    /// <summary>取某条的文案（给 TTS 回退与字幕兜底用）。</summary>
    string? TextOf(string key);

    /// <summary>取某条的预计时长（毫秒），未知返回 0。</summary>
    int MsOf(string key);
}

public sealed class VoicePackStore : IVoicePackStore
{
    private const string BundleDir = "voiceguide";
    private const string ManifestName = "manifest.json";

    private static readonly HttpClient Http = new()
    {
        Timeout = TimeSpan.FromSeconds(25),
    };

    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    private readonly ISettingsService _settings;
    private readonly SemaphoreSlim _initGate = new(1, 1);
    private readonly SemaphoreSlim _syncGate = new(1, 1);
    private readonly ConcurrentDictionary<string, Clip> _clips = new(StringComparer.Ordinal);

    private string _dir = string.Empty;
    private bool _initialized;
    private int _version;

    public VoicePackStore(ISettingsService settings) => _settings = settings;

    public bool Ready => !_clips.IsEmpty;
    public int Version => _version;
    public int Count => _clips.Count;
    public bool RemoteAvailable { get; private set; }
    public bool Probed { get; private set; }
    public string? LastSyncError { get; private set; }

    private string Dir => _dir.Length > 0
        ? _dir
        : _dir = Path.Combine(FileSystem.AppDataDirectory, "voicepack");

    public async Task<bool> EnsureAsync()
    {
        if (_initialized) return Ready;

        await _initGate.WaitAsync().ConfigureAwait(false);
        try
        {
            if (_initialized) return Ready;
            _initialized = true;

            try
            {
                Directory.CreateDirectory(Dir);
            }
            catch (Exception ex)
            {
                AppLog.W("语音", "创建语音包目录失败，将只用设备语音", ex);
                return false;
            }

            // 内置包：本地一条都没有时才解，避免把用户已经下载的新版本覆盖回旧版
            var localManifest = Path.Combine(Dir, ManifestName);
            var hasLocal = File.Exists(localManifest);
            await UnpackBundleAsync(force: !hasLocal).ConfigureAwait(false);

            if (!LoadLocal()) return false;

            AppLog.I("语音", $"语音包就绪：v{_version}，本地 {_clips.Count} 条（{Dir}）");
            return Ready;
        }
        finally
        {
            _initGate.Release();
        }
    }

    // ------------------------------------------------------------------
    // 内置包解包
    // ------------------------------------------------------------------

    private async Task UnpackBundleAsync(bool force)
    {
        Manifest? bundle = null;
        try
        {
            await using var stream = await FileSystem.OpenAppPackageFileAsync($"{BundleDir}/{ManifestName}")
                .ConfigureAwait(false);
            bundle = await JsonSerializer.DeserializeAsync<Manifest>(stream, Json).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            // 没打包内置包是正常情况（比如裁剪版），不当错误
            AppLog.I("语音", $"没有内置冷启动包（{ex.GetType().Name}），等待联网下载");
            return;
        }

        if (bundle?.clips is null || bundle.clips.Count == 0) return;

        var copied = 0;
        foreach (var (key, clip) in bundle.clips)
        {
            if (string.IsNullOrWhiteSpace(clip.file)) continue;

            var target = Path.Combine(Dir, clip.file);
            if (!force && File.Exists(target) && MatchesLocal(target, clip.sha)) continue;

            try
            {
                await using var src = await FileSystem.OpenAppPackageFileAsync($"{BundleDir}/{clip.file}")
                    .ConfigureAwait(false);
                await using var dst = File.Create(target);
                await src.CopyToAsync(dst).ConfigureAwait(false);
                copied++;
            }
            catch (Exception ex)
            {
                AppLog.W("语音", $"解包 {clip.file} 失败", ex);
            }
        }

        // 内置包只在「本地原本没有清单」时写入，避免覆盖已经下载的全量清单
        if (force)
        {
            try
            {
                await File.WriteAllTextAsync(Path.Combine(Dir, ManifestName),
                    JsonSerializer.Serialize(bundle, Json)).ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                AppLog.W("语音", "写入内置清单失败", ex);
            }
        }

        if (copied > 0)
            AppLog.I("语音", $"内置语音包解包完成：{copied} 条");
    }

    private static bool MatchesLocal(string path, string? sha)
    {
        if (string.IsNullOrEmpty(sha)) return true;          // 没记录就信它存在
        try
        {
            return Sha12(path) == sha;
        }
        catch
        {
            return false;
        }
    }

    // ------------------------------------------------------------------
    // 本地清单
    // ------------------------------------------------------------------

    private bool LoadLocal()
    {
        var path = Path.Combine(Dir, ManifestName);
        if (!File.Exists(path)) return false;

        try
        {
            var manifest = JsonSerializer.Deserialize<Manifest>(File.ReadAllText(path), Json);
            if (manifest?.clips is null || manifest.clips.Count == 0) return false;

            _clips.Clear();
            foreach (var (key, clip) in manifest.clips)
            {
                if (string.IsNullOrWhiteSpace(clip.file)) continue;
                var full = Path.Combine(Dir, clip.file);
                if (File.Exists(full)) _clips[key] = clip;
            }
            _version = manifest.version;
            return _clips.Count > 0;
        }
        catch (Exception ex)
        {
            AppLog.W("语音", "读取本地语音清单失败，当作没有语音包", ex);
            return false;
        }
    }

    // ------------------------------------------------------------------
    // 服务端同步
    // ------------------------------------------------------------------

    public async Task<bool> SyncAsync(bool force = false, CancellationToken ct = default)
    {
        // 家长没开语音提示就不该产生任何网络请求：
        // 语音包是可选资源，不做「反正用不上也先下载 5 MB」这种事，
        // 关着开关的家庭也就不会因为我们多一次对外连接。
        //
        // 唯一的例外是 force：家长亲手点了「检查语音包更新」。那是明确的意图，
        // 也是家长判断「到底是不是网络问题」的唯一手段 —— 这里再静默跳过，
        // 界面就只能报一个含糊的结论。
        if (!force && !_settings.Current.VoiceGuideEnabled)
        {
            LastSyncError = null;
            return false;
        }

        await EnsureAsync().ConfigureAwait(false);

        if (!await _syncGate.WaitAsync(0, ct).ConfigureAwait(false))
            return false;                  // 已经有一个同步在跑，不必排队

        try
        {
            var baseUrl = AppEndpoints.ResolveServer(_settings.Current.ServerUrl);

            // 版本相同就直接退出：正常使用每天只会走到这一步（一个 304，几十字节）
            Probed = true;                 // 从这一行起，失败原因都可以归到「网络/服务端」了
            using var probe = await Http.GetAsync($"{baseUrl}/api/voicepack/info", ct).ConfigureAwait(false);
            if (!probe.IsSuccessStatusCode)
            {
                RemoteAvailable = false;
                LastSyncError = $"服务端返回 {(int)probe.StatusCode}";
                return false;
            }

            RemoteAvailable = true;
            using var probeJson = JsonDocument.Parse(await probe.Content.ReadAsStringAsync(ct).ConfigureAwait(false));
            if (!probeJson.RootElement.TryGetProperty("available", out var av) || !av.GetBoolean())
            {
                return false;              // 服务端还没放语音包，继续用本地
            }
            var serverVersion = probeJson.RootElement.TryGetProperty("version", out var vn) && vn.TryGetInt32(out var n)
                ? n : 0;
            if (serverVersion <= 0) return false;

            if (serverVersion == _version && _clips.Count > 0)
            {
                AppLog.I("语音", $"语音包已是最新 v{_version}");
                LastSyncError = null;
                return true;
            }

            // 拉清单
            using var resp = await Http
                .GetAsync($"{baseUrl}/api/voicepack/manifest?version={_version}", ct)
                .ConfigureAwait(false);
            if (resp.StatusCode == System.Net.HttpStatusCode.NotModified) return true;
            if (!resp.IsSuccessStatusCode)
            {
                LastSyncError = $"清单下载失败 {(int)resp.StatusCode}";
                return false;
            }

            var json = await resp.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
            var remote = JsonSerializer.Deserialize<Manifest>(json, Json);
            if (remote?.clips is null || remote.clips.Count == 0)
            {
                LastSyncError = "清单为空";
                return false;
            }

            var missing = remote.clips
                .Where(kv => !string.IsNullOrWhiteSpace(kv.Value.file))
                .Where(kv =>
                {
                    var target = Path.Combine(Dir, kv.Value.file);
                    return !File.Exists(target) || !MatchesLocal(target, kv.Value.sha);
                })
                .ToList();

            var fetched = 0;
            var failed = 0;
            if (missing.Count > 0)
            {
                AppLog.I("语音", $"需要下载 {missing.Count} 条音频（本地 v{_version} → 服务端 v{remote.version}）");

                // 限流 3：并发太高在弱网 / 国产 ROM 的后台限速下反而更慢，且容易触发超时
                using var limiter = new SemaphoreSlim(3, 3);
                var tasks = missing.Select(async kv =>
                {
                    await limiter.WaitAsync(ct).ConfigureAwait(false);
                    try
                    {
                        if (await FetchClipAsync(baseUrl, kv.Value, ct).ConfigureAwait(false))
                            Interlocked.Increment(ref fetched);
                        else
                            Interlocked.Increment(ref failed);
                    }
                    finally
                    {
                        limiter.Release();
                    }
                }).ToList();

                await Task.WhenAll(tasks).ConfigureAwait(false);
            }

            // 清单只在「没有失败」时才升级版本号：否则下次启动会以为已经对齐，永远补不齐
            if (failed == 0)
            {
                await File.WriteAllTextAsync(Path.Combine(Dir, ManifestName),
                    JsonSerializer.Serialize(remote, Json), ct).ConfigureAwait(false);
                _version = remote.version;
                LoadLocal();
                LastSyncError = null;
                AppLog.I("语音", $"语音包已更新 v{_version}：新增 {fetched} 条，本地共 {_clips.Count} 条");
            }
            else
            {
                LoadLocal();               // 已下好的先用上
                LastSyncError = $"{failed} 条下载失败，下次启动重试";
                AppLog.W("语音", LastSyncError);
            }

            return failed == 0;
        }
        catch (OperationCanceledException)
        {
            return false;
        }
        catch (Exception ex)
        {
            LastSyncError = ex.Message;
            AppLog.W("语音", "语音包同步失败", ex);
            return false;
        }
        finally
        {
            _syncGate.Release();
        }
    }

    private async Task<bool> FetchClipAsync(string baseUrl, Clip clip, CancellationToken ct)
    {
        var target = Path.Combine(Dir, clip.file);
        var temp = target + ".part";
        try
        {
            using var resp = await Http
                .GetAsync($"{baseUrl}/voicepack/{Uri.EscapeDataString(clip.file)}", ct)
                .ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode) return false;

            await using (var fs = File.Create(temp))
            {
                await resp.Content.CopyToAsync(fs, ct).ConfigureAwait(false);
            }

            if (!File.Exists(temp) || new FileInfo(temp).Length < 512)
            {
                File.Delete(temp);
                return false;
            }
            if (!string.IsNullOrEmpty(clip.sha) && Sha12(temp) != clip.sha)
            {
                // 下坏了 / 被中间设备改了内容：宁可留旧文件，也不要播一条半截音频
                File.Delete(temp);
                return false;
            }

            File.Move(temp, target, overwrite: true);
            return true;
        }
        catch (Exception)
        {
            try { if (File.Exists(temp)) File.Delete(temp); } catch { }
            return false;
        }
    }

    // ------------------------------------------------------------------
    // 查询
    // ------------------------------------------------------------------

    public string? PathOf(string key)
        => _clips.TryGetValue(key, out var clip) ? Path.Combine(Dir, clip.file) : null;

    public string? TextOf(string key)
        => _clips.TryGetValue(key, out var clip) ? clip.text : null;

    public int MsOf(string key)
        => _clips.TryGetValue(key, out var clip) ? clip.ms : 0;

    private static string Sha12(string path)
    {
        using var fs = File.OpenRead(path);
        return Convert.ToHexString(SHA1.HashData(fs)).ToLowerInvariant()[..12];
    }

    // ------------------------------------------------------------------
    // 清单模型（字段名与服务端 manifest.json 一致）
    // ------------------------------------------------------------------

    private sealed class Manifest
    {
        public int version { get; set; }
        public string? builtAt { get; set; }
        public string? voice { get; set; }
        public string? rate { get; set; }
        public string? format { get; set; }
        public Dictionary<string, Clip>? clips { get; set; }
    }

    private sealed class Clip
    {
        public string file { get; set; } = string.Empty;
        public string? text { get; set; }
        public string? group { get; set; }
        public int ms { get; set; }
        public long bytes { get; set; }
        public string? sha { get; set; }
    }
}
