namespace KidsSafeServer.Auth;

/// <summary>
/// 账号存储抽象。两套实现：
///   * <see cref="AccountStore"/>     —— 单文件 JSON，适合开发机 / 家长自建的小规模部署；
///   * <see cref="MySqlAccountStore"/> —— MySQL 8.0，正式服务器用（连接串存在才启用）。
///
/// 接口方法都是同步的：账号操作都是毫秒级的小查询，注册/登录本来就是低频操作，
/// 引 async 只会把调用链（AuthService / Program 的路由）整条改一遍。
/// </summary>
public interface IAccountStore
{
    int Count { get; }

    /// <summary>老客户端固定令牌映射到哪个账号（首个注册账号）。</summary>
    string? BootstrapAccountId { get; set; }

    List<Account> All();

    Account? Find(string id);

    Account? FindByUsername(string username);

    Account? FindByPairCode(string code);

    void Add(Account account);

    void Update(Account account);

    /// <summary>
    /// 删除账号（管理后台用）。实现方要连设备记录一起清掉；
    /// 若删的是 <see cref="BootstrapAccountId"/>，调用方负责把它改到别的账号或清空。
    /// </summary>
    void Remove(string id);

    /// <summary>生成不与现存账号冲突的 Id（u_ + 8 位十六进制）。</summary>
    string NewId();

    /// <summary>生成 6 位数字配对码，避开已占用/未过期的。</summary>
    string NewPairCode();
}
