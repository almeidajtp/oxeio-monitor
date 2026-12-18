using System.Text.Json;

namespace oXeio.Core.Apps;

/// <summary>
/// Pilot allowlist — the only apps/sites this agent may look at closely.
///
/// ⭐ Screenshots are taken only while an allowed app is in the foreground,
/// and app-usage rows for anything else are collapsed into one generic
/// <see cref="OtherProcessName"/> bucket (no title, no domain) — so total
/// time is preserved but nothing about the non-work window leaves the PC.
///
/// A window is allowed if ANY of these match:
/// <list type="bullet">
/// <item>process name (case-insensitive; ".exe" optional on either side)</item>
/// <item>browser domain, by suffix on a label boundary
///   (<c>app.acessorias.com</c> matches <c>acessorias.com</c>,
///   <c>evilacessorias.com</c> does not)</item>
/// <item>window title contains a keyword (case-insensitive) — for apps whose
///   real process name is not known in advance (Domínio's remote window)</item>
/// </list>
///
/// ⚠️ All lists empty = filter OFF (original behaviour, everything recorded).
/// ⚠️ Private/incognito windows are never allowed, whatever they show.
/// </summary>
public sealed record AppAllowlist
{
    /// <summary>File name of the override, looked up in the agent data folder.</summary>
    public const string FileName = "app-allowlist.json";

    /// <summary>Process name reported for every non-allowed window.</summary>
    public const string OtherProcessName = "Outros";

    public IReadOnlyList<string> Processes { get; init; } = [];
    public IReadOnlyList<string> Domains { get; init; } = [];
    public IReadOnlyList<string> TitleKeywords { get; init; } = [];

    /// <summary>Pilot defaults (Domínio, Acessórias, Excel, Outlook).</summary>
    public static AppAllowlist Default { get; } = new()
    {
        Processes = ["TRComputerPluginWindows.exe", "EXCEL.EXE", "OUTLOOK.EXE", "olk.exe"],
        Domains =
        [
            "acessorias.com",
            "outlook.office.com",
            "outlook.office365.com",
            "outlook.live.com",
            "outlook.cloud.microsoft",
        ],
        TitleKeywords = ["Domínio", "Dominio"],
    };

    /// <summary>No filter at all.</summary>
    public static AppAllowlist Off { get; } = new();

    public bool IsEnabled => Processes.Count > 0 || Domains.Count > 0 || TitleKeywords.Count > 0;

    /// <summary>The generic sample every non-allowed window is replaced with.</summary>
    public static WindowSample Other { get; } = new() { ProcessName = OtherProcessName };

    public bool Allows(WindowSample sample)
    {
        ArgumentNullException.ThrowIfNull(sample);
        return Allows(sample.ProcessName, sample.WindowTitle, sample.RawUrl);
    }

    /// <param name="urlOrDomain">Raw address-bar text or a bare host; <c>null</c> if not a browser / unreadable.</param>
    public bool Allows(string? processName, string? windowTitle, string? urlOrDomain)
    {
        if (!IsEnabled) return true;

        // ⚠️ Never in a private window — not even for an allowed domain.
        if (DomainParser.LooksPrivate(windowTitle)) return false;

        if (!string.IsNullOrWhiteSpace(processName))
        {
            var process = StripExe(processName);
            foreach (var p in Processes)
            {
                if (string.Equals(process, StripExe(p), StringComparison.OrdinalIgnoreCase)) return true;
            }
        }

        var host = DomainParser.Extract(urlOrDomain);
        if (host is not null)
        {
            foreach (var d in Domains)
            {
                var domain = NormalizeDomain(d);
                if (domain.Length == 0) continue;

                if (host == domain || host.EndsWith("." + domain, StringComparison.Ordinal)) return true;
            }
        }

        if (!string.IsNullOrEmpty(windowTitle))
        {
            foreach (var k in TitleKeywords)
            {
                if (!string.IsNullOrWhiteSpace(k)
                    && windowTitle.Contains(k.Trim(), StringComparison.OrdinalIgnoreCase)) return true;
            }
        }

        return false;
    }

    /// <summary>The sample itself if allowed, otherwise <see cref="Other"/>.</summary>
    public WindowSample Mask(WindowSample sample) => Allows(sample) ? sample : Other;

    /// <summary>
    /// May a screenshot be taken with <paramref name="front"/> in the foreground?
    ///
    /// ⚠️ Fails closed: with the filter on, an unknown foreground (<c>null</c>)
    /// or an already-masked sample means no screenshot.
    /// </summary>
    public bool AllowsCapture(WindowSample? front)
    {
        if (!IsEnabled) return true;
        if (front is null || ReferenceEquals(front, Other)) return false;

        return Allows(front);
    }

    /// <summary>
    /// Parses the JSON override. Missing or <c>null</c> lists are empty —
    /// the file replaces the defaults entirely, it does not merge with them.
    /// </summary>
    /// <exception cref="JsonException">Malformed JSON.</exception>
    public static AppAllowlist Parse(string json)
    {
        var dto = JsonSerializer.Deserialize<FileDto>(json, JsonOptions)
                  ?? throw new JsonException("allowlist file is empty (null)");

        return new AppAllowlist
        {
            Processes = Clean(dto.Processes),
            Domains = Clean(dto.Domains),
            TitleKeywords = Clean(dto.TitleKeywords),
        };
    }

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
    };

    private sealed record FileDto
    {
        public string?[]? Processes { get; init; }
        public string?[]? Domains { get; init; }
        public string?[]? TitleKeywords { get; init; }
    }

    private static string[] Clean(string?[]? values) =>
        values is null
            ? []
            : values.Where(v => !string.IsNullOrWhiteSpace(v)).Select(v => v!.Trim()).ToArray();

    private static string StripExe(string name)
    {
        var n = name.Trim();
        return n.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? n[..^4] : n;
    }

    /// <summary>"*.acessorias.com", ".acessorias.com", "https://acessorias.com/" → "acessorias.com".</summary>
    private static string NormalizeDomain(string value)
    {
        var v = value.Trim();
        if (v.StartsWith("*.", StringComparison.Ordinal)) v = v[2..];
        v = v.TrimStart('.');

        return DomainParser.Extract(v) ?? v.ToLowerInvariant();
    }
}
