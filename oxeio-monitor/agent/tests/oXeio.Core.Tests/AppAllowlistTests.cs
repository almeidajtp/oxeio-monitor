using System.Text.Json;

using oXeio.Core.Agent;
using oXeio.Core.Apps;
using oXeio.Core.Capture;
using oXeio.Core.Models;
using oXeio.Core.Tracking;

namespace oXeio.Core.Tests;

/// <summary>Pilot allowlist — only Domínio, Acessórias, Excel and Outlook.</summary>
public class AppAllowlistTests
{
    private static readonly AppAllowlist List = AppAllowlist.Default;

    // ── process ─────────────────────────────────────────────────────────────

    [Theory]
    [InlineData("EXCEL.EXE")]
    [InlineData("excel.exe")]
    [InlineData("Excel.exe")]
    [InlineData("EXCEL")]
    [InlineData("OUTLOOK.EXE")]
    [InlineData("olk.exe")]
    [InlineData("TRComputerPluginWindows.exe")]
    [InlineData("trcomputerpluginwindows.EXE")]
    public void Allowed_process_case_insensitive(string process) =>
        Assert.True(List.Allows(process, null, null));

    [Theory]
    [InlineData("WINWORD.EXE")]
    [InlineData("WhatsApp.exe")]
    [InlineData("EXCEL2.EXE")]
    [InlineData("notEXCEL.EXE")]
    [InlineData("")]
    public void Other_process_not_allowed(string process) =>
        Assert.False(List.Allows(process, "Some window", null));

    // ── title (Domínio) ─────────────────────────────────────────────────────

    [Theory]
    [InlineData("Domínio Escrita Fiscal")]
    [InlineData("Dominio Folha")]
    [InlineData("DOMÍNIO - Contabilidade")]
    [InlineData("domínio")]
    [InlineData("Thomson Reuters | dominio Web")]
    public void Title_with_Dominio_allowed_whatever_the_process(string title) =>
        Assert.True(List.Allows("mstsc.exe", title, null));

    [Fact]
    public void Title_without_keyword_not_allowed() =>
        Assert.False(List.Allows("mstsc.exe", "Remote Desktop", null));

    // ── domain ──────────────────────────────────────────────────────────────

    [Theory]
    [InlineData("https://app.acessorias.com/sistema/clientes?id=12")]
    [InlineData("acessorias.com")]
    [InlineData("app.acessorias.com/painel")]
    [InlineData("https://deep.sub.acessorias.com")]
    [InlineData("https://outlook.office.com/mail/inbox")]
    [InlineData("outlook.office365.com/owa/")]
    [InlineData("https://outlook.live.com/mail/0/")]
    [InlineData("https://outlook.cloud.microsoft/mail/")]
    [InlineData("HTTPS://APP.ACESSORIAS.COM/")]
    public void Allowed_domain_by_suffix(string url) =>
        Assert.True(List.Allows("msedge.exe", "anything", url));

    [Theory]
    [InlineData("https://evilacessorias.com/")]
    [InlineData("https://acessorias.com.evil.net/")]
    [InlineData("https://notoutlook.office.com/")]
    [InlineData("https://office.com/")]
    [InlineData("https://google.com/search?q=acessorias.com")]
    [InlineData("https://acessorias.co/")]
    public void Suffix_false_positive_not_allowed(string url) =>
        Assert.False(List.Allows("chrome.exe", "anything", url));

    [Theory]
    [InlineData("chrome.exe")]
    [InlineData("msedge.exe")]
    [InlineData("firefox.exe")]
    public void Browser_without_url_not_allowed(string browser) =>
        Assert.False(List.Allows(browser, "Nova guia", null));

    [Fact]
    public void Private_window_never_allowed_even_on_allowed_domain() =>
        Assert.False(List.Allows(
            "msedge.exe", "Acessórias - [InPrivate] - Microsoft Edge", "https://app.acessorias.com/"));

    // ── empty list = no filter ──────────────────────────────────────────────

    [Fact]
    public void Empty_list_allows_everything()
    {
        Assert.False(AppAllowlist.Off.IsEnabled);
        Assert.True(AppAllowlist.Off.Allows("WhatsApp.exe", "Conversa", null));
        Assert.True(AppAllowlist.Off.AllowsCapture(null));

        var sample = new WindowSample { ProcessName = "WhatsApp.exe", WindowTitle = "Conversa" };
        Assert.Same(sample, AppAllowlist.Off.Mask(sample));
    }

    [Fact]
    public void Parse_all_lists_empty_is_off() =>
        Assert.False(AppAllowlist.Parse("""{ "processes": [], "domains": [], "titleKeywords": [] }""").IsEnabled);

    [Fact]
    public void Parse_empty_object_is_off() =>
        Assert.False(AppAllowlist.Parse("{}").IsEnabled);

    // ── parse ───────────────────────────────────────────────────────────────

    [Fact]
    public void Parse_reads_lists_and_cleans_entries()
    {
        var list = AppAllowlist.Parse("""
            {
              // comments allowed
              "processes": ["EXCEL.EXE", "  ", null],
              "domains": ["*.acessorias.com", "https://outlook.office.com/"],
              "titleKeywords": ["Domínio"],
            }
            """);

        Assert.Equal(new[] { "EXCEL.EXE" }, list.Processes);
        Assert.True(list.Allows("chrome.exe", null, "https://app.acessorias.com/x"));
        Assert.True(list.Allows("chrome.exe", null, "https://acessorias.com/"));
        Assert.True(list.Allows("chrome.exe", null, "outlook.office.com/mail"));
        Assert.False(list.Allows("OUTLOOK.EXE", null, null)); // the file replaces the defaults
    }

    [Fact]
    public void Parse_invalid_json_throws() =>
        Assert.ThrowsAny<JsonException>(() => AppAllowlist.Parse("{ processes: "));

    // ── mask / capture ──────────────────────────────────────────────────────

    [Fact]
    public void Mask_replaces_not_allowed_with_generic_other()
    {
        var masked = List.Mask(new WindowSample
        {
            ProcessName = "chrome.exe",
            AppName = "Google Chrome",
            WindowTitle = "YouTube",
            RawUrl = "https://youtube.com/watch?v=1",
            IsBrowser = true,
        });

        Assert.Same(AppAllowlist.Other, masked);
        Assert.Equal(AppAllowlist.OtherProcessName, masked.ProcessName);
        Assert.Null(masked.AppName);
        Assert.Null(masked.WindowTitle);
        Assert.Null(masked.RawUrl);
    }

    [Fact]
    public void Capture_needs_known_allowed_foreground()
    {
        Assert.True(List.AllowsCapture(new WindowSample { ProcessName = "EXCEL.EXE" }));
        Assert.False(List.AllowsCapture(new WindowSample { ProcessName = "WhatsApp.exe" }));
        Assert.False(List.AllowsCapture(AppAllowlist.Other));
        Assert.False(List.AllowsCapture(null)); // unknown foreground → fail closed
    }

    // ── tracker integration ─────────────────────────────────────────────────

    private static readonly DateTimeOffset T0 =
        new(2026, 8, 10, 10, 0, 0, TimeSpan.FromHours(6));

    [Fact]
    public void Tracker_collapses_not_allowed_apps_into_one_other_row()
    {
        var t = new AppUsageTracker(allowlist: List);
        var closed = new List<AppUsageRecord>();

        closed.AddRange(t.Observe(new() { ProcessName = "WhatsApp.exe", WindowTitle = "Maria" }, T0, SegmentState.Active));
        closed.AddRange(t.Observe(
            new() { ProcessName = "chrome.exe", WindowTitle = "YouTube", RawUrl = "youtube.com", IsBrowser = true },
            T0.AddSeconds(30), SegmentState.Active));
        closed.AddRange(t.Observe(new() { ProcessName = "EXCEL.EXE", WindowTitle = "Balancete.xlsx" }, T0.AddSeconds(60), SegmentState.Active));
        closed.AddRange(t.CloseAll(T0.AddSeconds(90)));

        Assert.Equal(2, closed.Count);

        var other = closed[0];
        Assert.Equal(AppAllowlist.OtherProcessName, other.ProcessName);
        Assert.Null(other.AppName);
        Assert.Null(other.WindowTitle);
        Assert.Null(other.Domain);
        Assert.False(other.IsBrowser ?? true);
        Assert.Equal(60, other.DurationSec); // total time preserved

        var excel = closed[1];
        Assert.Equal("EXCEL.EXE", excel.ProcessName);
        Assert.Equal("Balancete.xlsx", excel.WindowTitle);
        Assert.Equal(30, excel.DurationSec);
    }

    [Fact]
    public void Tracker_keeps_allowed_domain_and_title()
    {
        var t = new AppUsageTracker(allowlist: List);

        t.Observe(new()
        {
            ProcessName = "msedge.exe",
            WindowTitle = "Acessórias - Clientes",
            RawUrl = "https://app.acessorias.com/clientes?id=9",
            IsBrowser = true,
        }, T0, SegmentState.Active);

        Assert.True(List.AllowsCapture(t.Current));

        var r = Assert.Single(t.CloseAll(T0.AddSeconds(20)));
        Assert.Equal("msedge.exe", r.ProcessName);
        Assert.Equal("app.acessorias.com", r.Domain);
        Assert.Equal("Acessórias - Clientes", r.WindowTitle);
    }

    [Fact]
    public void Tracker_current_is_masked_so_capture_is_blocked()
    {
        var t = new AppUsageTracker(allowlist: List);

        t.Observe(new() { ProcessName = "WhatsApp.exe", WindowTitle = "Maria" }, T0, SegmentState.Active);

        Assert.Same(AppAllowlist.Other, t.Current);
        Assert.False(List.AllowsCapture(t.Current));
    }

    [Fact]
    public void Tracker_without_allowlist_is_unchanged()
    {
        var t = new AppUsageTracker();

        t.Observe(new() { ProcessName = "WhatsApp.exe", WindowTitle = "Maria" }, T0, SegmentState.Active);

        var r = Assert.Single(t.CloseAll(T0.AddSeconds(20)));
        Assert.Equal("WhatsApp.exe", r.ProcessName);
        Assert.Equal("Maria", r.WindowTitle);
    }

    // ── capture gate ────────────────────────────────────────────────────────

    /// <summary>Dhaka noon — inside the default capture window.</summary>
    private static readonly DateTimeOffset Noon = new(2026, 8, 12, 6, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Gate_blocks_when_app_not_allowed() =>
        Assert.Equal(
            CaptureGate.Verdict.AppNotAllowed,
            CaptureGate.Check(SegmentState.Active, enrolled: true, revoked: false,
                CaptureWindow.Default, Noon, appAllowed: false));

    [Fact]
    public void Gate_allows_when_app_allowed() =>
        Assert.True(CaptureGate.Allows(SegmentState.Active, enrolled: true, revoked: false,
            CaptureWindow.Default, Noon, appAllowed: true));

    [Fact]
    public void Gate_default_is_no_allowlist() =>
        Assert.Equal(
            CaptureGate.Verdict.Allowed,
            CaptureGate.Check(SegmentState.Active, enrolled: true, revoked: false, CaptureWindow.Default, Noon));

    /// <summary>The more fundamental reasons still win — they explain the skip better.</summary>
    [Fact]
    public void Gate_earlier_reasons_take_precedence()
    {
        Assert.Equal(
            CaptureGate.Verdict.Revoked,
            CaptureGate.Check(SegmentState.Active, enrolled: true, revoked: true,
                CaptureWindow.Default, Noon, appAllowed: false));
        Assert.Equal(
            CaptureGate.Verdict.NotActive,
            CaptureGate.Check(SegmentState.Idle, enrolled: true, revoked: false,
                CaptureWindow.Default, Noon, appAllowed: false));
    }
}
