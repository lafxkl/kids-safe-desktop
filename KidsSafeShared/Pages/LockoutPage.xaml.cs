using Microsoft.Maui.Controls;

using KidsSafeDesktop.Helpers;

namespace KidsSafeDesktop.Pages;

public partial class LockoutPage : ContentPage
{
    public LockoutPage()
    {
        InitializeComponent();
        NavigationPage.SetHasNavigationBar(this, false);
    }

    protected override bool OnBackButtonPressed() => true;

    private async void OnParentEnter(object sender, EventArgs e)
    {
        await Navigation.PushGuardedAsync(new ParentGatePage());
    }
}
