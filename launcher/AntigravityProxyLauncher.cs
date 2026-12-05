using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace AntigravityProxy
{
    internal static class JobObjectHelper
    {
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string lpName);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetInformationJobObject(IntPtr hJob, int infoType, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

        private const int JobObjectExtendedLimitInformation = 9;
        private const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit;
            public long PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize;
            public UIntPtr MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass;
            public uint SchedulingClass;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct IO_COUNTERS
        {
            public ulong ReadOperationCount;
            public ulong WriteOperationCount;
            public ulong OtherOperationCount;
            public ulong ReadTransferCount;
            public ulong WriteTransferCount;
            public ulong OtherTransferCount;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit;
            public UIntPtr JobMemoryLimit;
            public UIntPtr PeakProcessMemoryUsed;
            public UIntPtr PeakJobMemoryUsed;
        }

        private static IntPtr _jobHandle = IntPtr.Zero;

        public static void Initialize()
        {
            try
            {
                _jobHandle = CreateJobObject(IntPtr.Zero, null);
                if (_jobHandle == IntPtr.Zero) return;

                var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

                int length = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
                IntPtr ptr = Marshal.AllocHGlobal(length);
                try
                {
                    Marshal.StructureToPtr(info, ptr, false);
                    SetInformationJobObject(_jobHandle, JobObjectExtendedLimitInformation, ptr, (uint)length);
                }
                finally
                {
                    Marshal.FreeHGlobal(ptr);
                }
            }
            catch
            {
            }
        }

        public static void Attach(Process proc)
        {
            try
            {
                if (_jobHandle != IntPtr.Zero && proc != null && !proc.HasExited)
                {
                    AssignProcessToJobObject(_jobHandle, proc.Handle);
                }
            }
            catch
            {
            }
        }
    }

    internal sealed class ExternalClashTarget
    {
        public string Name;
        public string ClientType;
        public string ConfigPath;
        public int MixedPort;
        public string Controller;
        public string Secret;
    }

    internal static class Program
    {
        private const int BridgePort = 17897;
        private const int InternalMihomoPort = 17898;
        private const int ProbeListenerPort = 17899;
        private const int InternalControllerPort = 19097;
        private const int DefaultVergePort = 7897;
        private const int DefaultVergeControllerPort = 9097;

        private const string OutboundGateGroup = "🛡️AGY合规出口";
        private const string AutoFailoverGroup = "🛡️自动故障转移";
        private const string FastPrimaryGroup = "⚡AGY极速主力";
        private const string SafeFallbackGroup = "⚡AGY合规备用";
        private const string SingleProbeGroup = "🔍AGY单节点探测";
        private const string MutexName = "Local\\AntigravityProxySupervisor_v1";

        private static readonly string ProxyRootDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
        private static readonly string MihomoExePath = Path.Combine(ProxyRootDir, "agy-mihomo.exe");
        private static readonly string MihomoDataDir = Path.Combine(ProxyRootDir, "mihomo-data");
        private static readonly string GeneratedConfigPath = Path.Combine(MihomoDataDir, "agy-mihomo.yaml");
        private static readonly string RuntimeStatusPath = Path.Combine(ProxyRootDir, "runtime-status.json");
        private static readonly string ExternalTargetsPath = Path.Combine(ProxyRootDir, "external-clash-targets.json");
        private static readonly string LogFilePath = Path.Combine(ProxyRootDir, "proxy.log");
        private static readonly string SettingsIniPath = Path.Combine(ProxyRootDir, "proxy-settings.ini");

        private static string _antigravityExe = AutoDetectAntigravityExe();
        private static string _vergeDataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "io.github.clash-verge-rev.clash-verge-rev");
        private static string _vergeAppDir = AutoDetectVergeAppDir();
        private static string _customMihomoExe = "";
        private static string _proxyPanelDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            ".gemini", "config", "plugins", "agy-proxy", "sidecars", "proxy_panel");

        // Default to unified multi-source internal core; user can toggle to "auto" for Clash-family global reuse
        private static string _channelPolicy = "internal";
        private static bool _autoBindPhysicalInterface = true;
        private static string _routingSelection = FastPrimaryGroup;
        private static string _lastAppliedSelection = "";
        private static string _detectedPhysicalInterface = "";
        private static string _preferredIncludeFilter = @"(?i)(香港|HK|日本|JP|新加坡|SG|美国|US|台湾|TW|德国|DE|荷兰|NL|gemini|IEPL|IPLC|专线|主力)";
        private static string _strictBannedFilter = @"(?i)(官网|续费|到期|剩余|流量|套餐|重置|rst:|exp:|无法使用|最新软件|中国|大陆|\bCN\b|深圳|广州|上海|北京|澳门|\bMO\b|Macau|俄罗斯|\bRU\b|Moscow|乌克兰|\bUA\b|白俄|\bBY\b|伊朗|\bIR\b|朝鲜|\bKP\b|叙利亚|古巴)";

        private static string AutoDetectAntigravityExe()
        {
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string progFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string[] candidates =
            {
                Path.Combine(localAppData, "Programs", "Antigravity", "Antigravity.exe"),
                Path.Combine(progFiles, "Antigravity", "Antigravity.exe"),
                @"D:\Programs\antigravity\Antigravity.exe",
                @"D:\Program Files\Antigravity\Antigravity.exe",
                @"C:\Programs\Antigravity\Antigravity.exe"
            };
            foreach (string c in candidates)
            {
                if (File.Exists(c)) return c;
            }
            return candidates[0];
        }

        private static string AutoDetectVergeAppDir()
        {
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string progFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string[] candidates =
            {
                Path.Combine(progFiles, "Clash Verge"),
                Path.Combine(localAppData, "Programs", "Clash Verge"),
                @"D:\Program Files\Clash Verge",
                @"C:\Program Files\Clash Verge"
            };
            foreach (string c in candidates)
            {
                if (Directory.Exists(c) && File.Exists(Path.Combine(c, "verge-mihomo.exe"))) return c;
            }
            return "";
        }

        private static string DiscoverAnyMihomoCoreBinary()
        {
            if (!string.IsNullOrWhiteSpace(_customMihomoExe) && File.Exists(_customMihomoExe))
                return _customMihomoExe;

            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string progFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);

            var candidates = new List<string>();
            if (!string.IsNullOrWhiteSpace(_vergeAppDir))
            {
                candidates.Add(Path.Combine(_vergeAppDir, "verge-mihomo.exe"));
                candidates.Add(Path.Combine(_vergeAppDir, "verge-mihomo-alpha.exe"));
                candidates.Add(Path.Combine(_vergeAppDir, "mihomo.exe"));
            }

            string[] searchList =
            {
                Path.Combine(progFiles, "Clash Verge", "verge-mihomo.exe"),
                Path.Combine(localAppData, "Programs", "Clash Verge", "verge-mihomo.exe"),
                @"D:\Program Files\Clash Verge\verge-mihomo.exe",
                @"C:\Program Files\Clash Verge\verge-mihomo.exe",
                Path.Combine(progFiles, "Mihomo Party", "resources", "sidecar", "mihomo.exe"),
                Path.Combine(progFiles, "Clash Party", "resources", "sidecar", "mihomo.exe"),
                Path.Combine(localAppData, "Programs", "mihomo-party", "resources", "sidecar", "mihomo.exe"),
                Path.Combine(localAppData, "Programs", "clash-party", "resources", "sidecar", "mihomo.exe"),
                @"D:\Program Files\Mihomo Party\resources\sidecar\mihomo.exe",
                @"D:\Program Files\Clash Party\resources\sidecar\mihomo.exe",
                Path.Combine(progFiles, "FlClash", "FlClashCore.exe"),
                Path.Combine(localAppData, "Programs", "FlClash", "FlClashCore.exe"),
                @"D:\Program Files\FlClash\FlClashCore.exe",
                Path.Combine(progFiles, "Clash Nyanpasu", "mihomo.exe"),
                Path.Combine(localAppData, "Programs", "Clash Nyanpasu", "mihomo.exe"),
                Path.Combine(appData, "v2rayN", "bin", "mihomo", "mihomo.exe"),
                @"C:\v2rayN\bin\mihomo\mihomo.exe",
                @"D:\v2rayN\bin\mihomo\mihomo.exe",
                @"D:\Programs\v2rayN\bin\mihomo\mihomo.exe"
            };
            candidates.AddRange(searchList);

            foreach (string c in candidates)
            {
                if (!string.IsNullOrWhiteSpace(c) && File.Exists(c)) return c;
            }
            return null;
        }

        private static readonly object LogLock = new object();
        private static readonly object MihomoLock = new object();
        private static readonly object EnvSpawnLock = new object();

        private static volatile bool _useExternal = false;
        private static volatile int _externalPort = DefaultVergePort;
        private static string _externalClientName = "";
        private static string _externalController = "127.0.0.1:" + DefaultVergeControllerPort;
        private static volatile bool _forceIgnoreExternal = false;
        private static volatile bool _shuttingDown = false;
        private static int _activeInternalConnections = 0;
        private static DateTime _internalIdleSinceUtc = DateTime.UtcNow;
        private static Process _mihomoProcess = null;

        private static readonly HashSet<string> StrippedTopLevelKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "mixed-port",
            "port",
            "socks-port",
            "redir-port",
            "tproxy-port",
            "allow-lan",
            "bind-address",
            "interface-name",
            "external-controller",
            "external-controller-tls",
            "external-ui",
            "external-ui-url",
            "external-ui-name",
            "tun",
            "ebpf",
            "dns",
            "ipv6",
            "tcp-concurrent",
            "disable-keep-alive",
            "keep-alive-idle",
            "keep-alive-interval",
            "unified-delay",
            "mode",
            "listeners",
            "rules",
            "rule-providers"
        };

        [STAThread]
        public static int Main(string[] args)
        {
            ClearOwnProxyEnvironment();
            CleanUpOldLauncherBinary();
            LoadOptionalSettings();

            var forwardArgs = new List<string>();
            bool configOnlyTest = false;
            bool daemonOnly = false;
            bool attachMode = false;

            foreach (string a in args)
            {
                if (string.Equals(a, "--agy-test-config", StringComparison.OrdinalIgnoreCase))
                    configOnlyTest = true;
                else if (string.Equals(a, "--agy-daemon-only", StringComparison.OrdinalIgnoreCase))
                    daemonOnly = true;
                else if (string.Equals(a, "--agy-attach", StringComparison.OrdinalIgnoreCase))
                    attachMode = true;
                else if (string.Equals(a, "--agy-ignore-external", StringComparison.OrdinalIgnoreCase))
                    _forceIgnoreExternal = true;
                else
                    forwardArgs.Add(a);
            }

            if (configOnlyTest)
            {
                return RunConfigTest();
            }

            bool createdNew;
            Mutex mutex = null;
            try
            {
                mutex = new Mutex(true, MutexName, out createdNew);
            }
            catch
            {
                createdNew = false;
            }

            if (!createdNew)
            {
                if (!daemonOnly && !attachMode)
                {
                    Log("Supervisor already active on 127.0.0.1:" + BridgePort + "; forwarding launch to Antigravity.exe.");
                    LaunchAntigravity(forwardArgs);
                }
                return 0;
            }

            try
            {
                JobObjectHelper.Initialize();
                if (_autoBindPhysicalInterface)
                {
                    _detectedPhysicalInterface = DetectPhysicalInterfaceName() ?? "";
                }

                TcpListener listener = new TcpListener(IPAddress.Loopback, BridgePort);
                listener.Server.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, false);
                listener.Start();
                Log("=== Multi-Source Fail-Closed Supervisor started on 127.0.0.1:" + BridgePort + " (attach=" + attachMode + ", policy=" + _channelPolicy + ") ===");

                var ignoredInit = Task.Run(() => RefreshUpstreamState());

                if (!daemonOnly && !attachMode)
                {
                    LaunchAntigravity(forwardArgs);
                }

                var ignoredAccept = Task.Run(() => AcceptLoopAsync(listener));

                RunSupervisorMonitorLoop(listener, daemonOnly);

                return 0;
            }
            catch (Exception ex)
            {
                Log("Fatal supervisor error: " + ex);
                if (!daemonOnly && !attachMode && TryProbeTcpSync("127.0.0.1", BridgePort, 100))
                {
                    LaunchAntigravity(forwardArgs);
                }
                return 1;
            }
            finally
            {
                _shuttingDown = true;
                StopInternalMihomo("Supervisor exiting");
                if (mutex != null)
                {
                    try { mutex.ReleaseMutex(); } catch { }
                    mutex.Dispose();
                }
            }
        }

        private static void ClearOwnProxyEnvironment()
        {
            string[] vars = { "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "all_proxy", "no_proxy", "NODE_USE_ENV_PROXY" };
            foreach (string v in vars)
            {
                try { Environment.SetEnvironmentVariable(v, null); } catch { }
            }
        }

        private static void CleanUpOldLauncherBinary()
        {
            try
            {
                string prev = Path.Combine(ProxyRootDir, "AntigravityProxyLauncher.prev.exe");
                if (File.Exists(prev)) File.Delete(prev);
            }
            catch { }
        }

        private static void LoadOptionalSettings()
        {
            try
            {
                if (!File.Exists(SettingsIniPath)) return;
                foreach (string raw in File.ReadAllLines(SettingsIniPath, Encoding.UTF8))
                {
                    string line = raw.Trim();
                    if (line.Length == 0 || line.StartsWith("#") || line.StartsWith(";")) continue;
                    int eq = line.IndexOf('=');
                    if (eq <= 0) continue;
                    string k = line.Substring(0, eq).Trim();
                    string v = line.Substring(eq + 1).Trim();
                    if (string.Equals(k, "AntigravityExe", StringComparison.OrdinalIgnoreCase) && v.Length > 0)
                        _antigravityExe = v;
                    else if (string.Equals(k, "VergeDataDir", StringComparison.OrdinalIgnoreCase) && v.Length > 0)
                        _vergeDataDir = v;
                    else if (string.Equals(k, "VergeAppDir", StringComparison.OrdinalIgnoreCase) && v.Length > 0)
                        _vergeAppDir = v;
                    else if (string.Equals(k, "MihomoExe", StringComparison.OrdinalIgnoreCase) && v.Length > 0)
                        _customMihomoExe = v;
                    else if (string.Equals(k, "ProxyPanelDir", StringComparison.OrdinalIgnoreCase) && v.Length > 0)
                        _proxyPanelDir = v;
                    else if (string.Equals(k, "ChannelPolicy", StringComparison.OrdinalIgnoreCase) && v.Length > 0)
                        _channelPolicy = v;
                    else if (string.Equals(k, "AutoBindPhysicalInterface", StringComparison.OrdinalIgnoreCase))
                        _autoBindPhysicalInterface = !string.Equals(v, "false", StringComparison.OrdinalIgnoreCase) && v != "0";
                    else if (string.Equals(k, "RoutingSelection", StringComparison.OrdinalIgnoreCase) && v.Length > 0)
                        _routingSelection = v;
                    else if (string.Equals(k, "PreferredIncludeFilter", StringComparison.OrdinalIgnoreCase) && v.Length > 0)
                        _preferredIncludeFilter = v;
                    else if (string.Equals(k, "StrictBannedFilter", StringComparison.OrdinalIgnoreCase) && v.Length > 0)
                        _strictBannedFilter = v;
                }
            }
            catch { }
        }

        private static int RunConfigTest()
        {
            try
            {
                if (_autoBindPhysicalInterface)
                {
                    _detectedPhysicalInterface = DetectPhysicalInterfaceName() ?? "";
                }
                SyncMihomoAssetsAndConfig();
                if (!File.Exists(MihomoExePath))
                {
                    Console.Error.WriteLine("Missing agy-mihomo.exe at " + MihomoExePath);
                    return 2;
                }
                var psi = new ProcessStartInfo
                {
                    FileName = MihomoExePath,
                    Arguments = "-t -d \"" + MihomoDataDir + "\" -f \"" + GeneratedConfigPath + "\"",
                    UseShellExecute = false,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    CreateNoWindow = true
                };
                using (var p = Process.Start(psi))
                {
                    string stdout = p.StandardOutput.ReadToEnd();
                    string stderr = p.StandardError.ReadToEnd();
                    p.WaitForExit(10000);
                    Console.WriteLine(stdout);
                    if (!string.IsNullOrWhiteSpace(stderr)) Console.Error.WriteLine(stderr);
                    return p.ExitCode;
                }
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine(ex.ToString());
                return 1;
            }
        }

        private static void LaunchAntigravity(List<string> extraArgs)
        {
            if (!File.Exists(_antigravityExe))
            {
                Log("Antigravity executable not found: " + _antigravityExe);
                return;
            }

            string proxyUrl = "http://127.0.0.1:" + BridgePort;
            string noProxy = "localhost,127.0.0.1,::1";
            string bypassList = "<-loopback>;localhost;127.0.0.1;::1";

            var argParts = new List<string>();
            bool hasProxySwitch = false;
            foreach (string a in extraArgs)
            {
                if (a.StartsWith("--proxy-server", StringComparison.OrdinalIgnoreCase))
                    hasProxySwitch = true;
                argParts.Add(QuoteArg(a));
            }
            if (!hasProxySwitch)
            {
                argParts.Add("--proxy-server=\"" + proxyUrl + "\"");
                argParts.Add("--proxy-bypass-list=\"" + bypassList + "\"");
                argParts.Add("--disable-quic");
                argParts.Add("--force-webrtc-ip-handling-policy=disable_non_proxied_udp");
            }

            var psi = new ProcessStartInfo
            {
                FileName = _antigravityExe,
                Arguments = string.Join(" ", argParts),
                WorkingDirectory = Path.GetDirectoryName(_antigravityExe) ?? ProxyRootDir,
                UseShellExecute = false
            };

            lock (EnvSpawnLock)
            {
                Environment.SetEnvironmentVariable("HTTP_PROXY", proxyUrl);
                Environment.SetEnvironmentVariable("HTTPS_PROXY", proxyUrl);
                Environment.SetEnvironmentVariable("ALL_PROXY", proxyUrl);
                Environment.SetEnvironmentVariable("NO_PROXY", noProxy);
                Environment.SetEnvironmentVariable("NODE_USE_ENV_PROXY", "1");
                try
                {
                    Process.Start(psi);
                    Log("Launched Antigravity.exe with strict fail-closed proxy " + proxyUrl);
                }
                finally
                {
                    Environment.SetEnvironmentVariable("HTTP_PROXY", null);
                    Environment.SetEnvironmentVariable("HTTPS_PROXY", null);
                    Environment.SetEnvironmentVariable("ALL_PROXY", null);
                    Environment.SetEnvironmentVariable("NO_PROXY", null);
                    Environment.SetEnvironmentVariable("NODE_USE_ENV_PROXY", null);
                }
            }
        }

        private static string QuoteArg(string arg)
        {
            if (string.IsNullOrEmpty(arg)) return "\"\"";
            if (arg.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return arg;
            return "\"" + arg.Replace("\"", "\\\"") + "\"";
        }

        private static void RunSupervisorMonitorLoop(TcpListener listener, bool daemonOnly)
        {
            bool everSawAntigravity = false;
            int missingChecks = 0;
            DateTime startupGraceUntil = DateTime.UtcNow.AddSeconds(30);

            while (!_shuttingDown)
            {
                try
                {
                    RefreshUpstreamState();

                    if (!daemonOnly)
                    {
                        bool running = IsAntigravityRunning();
                        if (running)
                        {
                            everSawAntigravity = true;
                            missingChecks = 0;
                        }
                        else if (everSawAntigravity || DateTime.UtcNow > startupGraceUntil)
                        {
                            missingChecks++;
                            if (missingChecks >= 5)
                            {
                                Log("Antigravity.exe has exited; shutting down proxy supervisor.");
                                _shuttingDown = true;
                                try { listener.Stop(); } catch { }
                                break;
                            }
                        }
                    }
                }
                catch (Exception ex)
                {
                    Log("Monitor error: " + ex.Message);
                }

                Thread.Sleep(2000);
            }
        }

        private static bool IsAntigravityRunning()
        {
            try
            {
                Process[] procs = Process.GetProcessesByName("Antigravity");
                bool any = procs != null && procs.Length > 0;
                if (procs != null)
                {
                    foreach (var p in procs) p.Dispose();
                }
                return any;
            }
            catch
            {
                return true;
            }
        }

        private static List<ExternalClashTarget> LoadExternalClashTargets()
        {
            var targets = new List<ExternalClashTarget>();
            try
            {
                if (File.Exists(ExternalTargetsPath))
                {
                    string json = ReadAllTextShared(ExternalTargetsPath);
                    MatchCollection objs = Regex.Matches(json, @"\{[^{}]*\}");
                    foreach (Match m in objs)
                    {
                        string obj = m.Value;
                        string name = ExtractJsonStringField(obj, "name");
                        string clientType = ExtractJsonStringField(obj, "clientType");
                        string configPath = ExtractJsonStringField(obj, "configPath");
                        string controller = ExtractJsonStringField(obj, "controller");
                        string secret = ExtractJsonStringField(obj, "secret");
                        int mixedPort = ExtractJsonIntField(obj, "mixedPort");
                        if (mixedPort > 0 && mixedPort < 65536 && mixedPort != BridgePort && mixedPort != InternalMihomoPort)
                        {
                            targets.Add(new ExternalClashTarget
                            {
                                Name = string.IsNullOrEmpty(name) ? "外部 Clash" : name,
                                ClientType = clientType ?? "",
                                ConfigPath = configPath ?? "",
                                MixedPort = mixedPort,
                                Controller = string.IsNullOrEmpty(controller) ? ("127.0.0.1:" + DefaultVergeControllerPort) : controller,
                                Secret = secret ?? ""
                            });
                        }
                    }
                }
            }
            catch { }

            // Legacy fallback to Clash Verge Rev if no external targets file exists
            if (targets.Count == 0 && Directory.Exists(_vergeDataDir))
            {
                int port = ReadVergeMixedPort();
                string clashYaml = Path.Combine(_vergeDataDir, "clash-verge.yaml");
                string ctrl = "127.0.0.1:" + DefaultVergeControllerPort;
                string secret = "";
                if (File.Exists(clashYaml))
                {
                    try
                    {
                        string text = ReadAllTextShared(clashYaml);
                        Match cm = Regex.Match(text, @"(?m)^external-controller\s*:\s*([^\r\n#]+)");
                        if (cm.Success)
                        {
                            string v = cm.Groups[1].Value.Trim().Trim('\'', '"');
                            if (v.Length > 0) ctrl = v.StartsWith(":") ? ("127.0.0.1" + v) : v;
                        }
                        Match sm = Regex.Match(text, @"(?m)^secret\s*:\s*([^\r\n#]+)");
                        if (sm.Success) secret = sm.Groups[1].Value.Trim().Trim('\'', '"');
                    }
                    catch { }
                }
                targets.Add(new ExternalClashTarget
                {
                    Name = "Clash Verge Rev",
                    ClientType = "clash_verge",
                    ConfigPath = clashYaml,
                    MixedPort = port,
                    Controller = ctrl,
                    Secret = secret
                });
            }

            return targets;
        }

        private static string ExtractJsonStringField(string json, string field)
        {
            Match m = Regex.Match(json, "\"" + Regex.Escape(field) + "\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"");
            if (!m.Success) return "";
            try { return Regex.Unescape(m.Groups[1].Value); } catch { return m.Groups[1].Value; }
        }

        private static int ExtractJsonIntField(string json, string field)
        {
            Match m = Regex.Match(json, "\"" + Regex.Escape(field) + "\"\\s*:\\s*(\\d+)");
            if (!m.Success) return 0;
            int val;
            return int.TryParse(m.Groups[1].Value, out val) ? val : 0;
        }

        private static void RefreshUpstreamState()
        {
            if (_shuttingDown) return;

            LoadOptionalSettings();

            bool forceInternal = _forceIgnoreExternal ||
                                 string.Equals(_channelPolicy, "internal", StringComparison.OrdinalIgnoreCase);

            string rejectReason = forceInternal ? "channel policy set to internal" : "external Clash closed";
            bool anyExternalPortOpen = false;
            ExternalClashTarget compliantTarget = null;

            var externalTargets = LoadExternalClashTargets();
            if (!forceInternal)
            {
                foreach (var target in externalTargets)
                {
                    bool portOpen = TryProbeTcpSync("127.0.0.1", target.MixedPort, 80);
                    if (!portOpen) continue;
                    anyExternalPortOpen = true;
                    _externalPort = target.MixedPort;
                    _externalClientName = target.Name;
                    _externalController = target.Controller;

                    string reason;
                    if (IsExternalClashTargetStrictCompliant(target, out reason))
                    {
                        compliantTarget = target;
                        rejectReason = "";
                        break;
                    }
                    rejectReason = target.Name + ": " + reason;
                }
            }
            else if (externalTargets.Count > 0)
            {
                foreach (var target in externalTargets)
                {
                    if (TryProbeTcpSync("127.0.0.1", target.MixedPort, 60))
                    {
                        anyExternalPortOpen = true;
                        _externalPort = target.MixedPort;
                        _externalClientName = target.Name;
                        _externalController = target.Controller;
                        break;
                    }
                }
            }

            if (compliantTarget != null)
            {
                if (!_useExternal)
                {
                    Log("External " + compliantTarget.Name + " on 127.0.0.1:" + compliantTarget.MixedPort + " verified compliant (Global + supported region) -> routing new connections externally.");
                    _internalIdleSinceUtc = DateTime.UtcNow;
                }
                _externalPort = compliantTarget.MixedPort;
                _externalClientName = compliantTarget.Name;
                _externalController = compliantTarget.Controller;
                _useExternal = true;

                int activeConns = Interlocked.CompareExchange(ref _activeInternalConnections, 0, 0);
                if (activeConns > 0)
                {
                    _internalIdleSinceUtc = DateTime.UtcNow;
                }
                else if ((DateTime.UtcNow - _internalIdleSinceUtc).TotalSeconds >= 45)
                {
                    StopInternalMihomo("External " + compliantTarget.Name + " verified compliant and internal streams drained");
                }
            }
            else
            {
                if (_useExternal)
                {
                    Log("Switching to internal compliant agy-mihomo core (reason: " + (rejectReason ?? "external closed") + ").");
                }
                _useExternal = false;
                EnsureInternalMihomoRunning();
                ApplyInternalRoutingSelectionIfNeeded();
            }

            WriteRuntimeStatus(anyExternalPortOpen, rejectReason);
        }

        private static string EscapeJson(string s)
        {
            return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"");
        }

        private static void WriteRuntimeStatus(bool externalPortOpen, string externalNote)
        {
            try
            {
                int mihomoPid = 0;
                lock (MihomoLock)
                {
                    if (_mihomoProcess != null)
                    {
                        try { if (!_mihomoProcess.HasExited) mihomoPid = _mihomoProcess.Id; } catch { }
                    }
                }
                bool corePresent = File.Exists(MihomoExePath);
                string activeChannel = _useExternal ? "external_clash" : "internal_mihomo";
                string json = "{\n" +
                              "  \"activeChannel\": \"" + activeChannel + "\",\n" +
                              "  \"channelPolicy\": \"" + EscapeJson(_channelPolicy) + "\",\n" +
                              "  \"routingSelection\": \"" + EscapeJson(_routingSelection) + "\",\n" +
                              "  \"bridgePort\": " + BridgePort + ",\n" +
                              "  \"internalPort\": " + InternalMihomoPort + ",\n" +
                              "  \"probePort\": " + ProbeListenerPort + ",\n" +
                              "  \"internalControllerPort\": " + InternalControllerPort + ",\n" +
                              "  \"internalCorePresent\": " + (corePresent ? "true" : "false") + ",\n" +
                              "  \"internalPid\": " + mihomoPid + ",\n" +
                              "  \"physicalInterface\": \"" + EscapeJson(_detectedPhysicalInterface) + "\",\n" +
                              "  \"externalPort\": " + _externalPort + ",\n" +
                              "  \"externalClientName\": \"" + EscapeJson(_externalClientName) + "\",\n" +
                              "  \"externalController\": \"" + EscapeJson(_externalController) + "\",\n" +
                              "  \"externalPortOpen\": " + (externalPortOpen ? "true" : "false") + ",\n" +
                              "  \"externalNote\": \"" + EscapeJson(externalNote) + "\",\n" +
                              "  \"updatedAt\": \"" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "\"\n" +
                              "}";
                File.WriteAllText(RuntimeStatusPath, json, new UTF8Encoding(false));
            }
            catch { }
        }

        private static void ApplyInternalRoutingSelectionIfNeeded()
        {
            try
            {
                if (string.IsNullOrWhiteSpace(_routingSelection) || _routingSelection == _lastAppliedSelection)
                    return;

                string secret = ReadConfigSecret(GeneratedConfigPath);
                string url = "http://127.0.0.1:" + InternalControllerPort + "/proxies/" + Uri.EscapeDataString(OutboundGateGroup);
                string body = "{\"name\":\"" + EscapeJson(_routingSelection) + "\"}";
                if (HttpPutLocalJson(url, secret, body, 600))
                {
                    _lastAppliedSelection = _routingSelection;
                    Log("Applied internal routing selection -> " + _routingSelection);
                }
            }
            catch { }
        }

        private static string ReadConfigSecret(string yamlPath)
        {
            try
            {
                if (!File.Exists(yamlPath)) return "";
                string text = ReadAllTextShared(yamlPath);
                Match sm = Regex.Match(text, @"(?m)^secret\s*:\s*([^\r\n#]+)");
                if (sm.Success) return sm.Groups[1].Value.Trim().Trim('\'', '"');
            }
            catch { }
            return "";
        }

        private static bool HttpPutLocalJson(string url, string bearerSecret, string jsonBody, int timeoutMs)
        {
            try
            {
                byte[] bytes = Encoding.UTF8.GetBytes(jsonBody);
                var req = (HttpWebRequest)WebRequest.Create(url);
                req.Method = "PUT";
                req.Proxy = null;
                req.ContentType = "application/json; charset=utf-8";
                req.ContentLength = bytes.Length;
                req.Timeout = timeoutMs;
                req.ReadWriteTimeout = timeoutMs;
                if (!string.IsNullOrEmpty(bearerSecret))
                {
                    req.Headers["Authorization"] = "Bearer " + bearerSecret;
                }
                using (var reqStream = req.GetRequestStream())
                {
                    reqStream.Write(bytes, 0, bytes.Length);
                }
                using (var resp = (HttpWebResponse)req.GetResponse())
                {
                    return (int)resp.StatusCode >= 200 && (int)resp.StatusCode < 300;
                }
            }
            catch
            {
                return false;
            }
        }

        private static bool IsExternalClashTargetStrictCompliant(ExternalClashTarget target, out string rejectReason)
        {
            rejectReason = null;
            try
            {
                string controller = string.IsNullOrWhiteSpace(target.Controller)
                    ? ("127.0.0.1:" + DefaultVergeControllerPort)
                    : target.Controller.Trim();
                if (controller.StartsWith(":")) controller = "127.0.0.1" + controller;
                string secret = target.Secret ?? "";

                if (!string.IsNullOrWhiteSpace(target.ConfigPath) && File.Exists(target.ConfigPath))
                {
                    try
                    {
                        string yamlText = ReadAllTextShared(target.ConfigPath);
                        Match cm = Regex.Match(yamlText, @"(?m)^external-controller\s*:\s*([^\r\n#]+)");
                        if (cm.Success)
                        {
                            string v = cm.Groups[1].Value.Trim().Trim('\'', '"');
                            if (v.Length > 0) controller = v.StartsWith(":") ? ("127.0.0.1" + v) : v;
                        }
                        Match sm = Regex.Match(yamlText, @"(?m)^secret\s*:\s*([^\r\n#]+)");
                        if (sm.Success)
                        {
                            secret = sm.Groups[1].Value.Trim().Trim('\'', '"');
                        }
                    }
                    catch { }
                }

                string cfgJson = HttpGetLocal("http://" + controller + "/configs", secret, 400);
                if (string.IsNullOrEmpty(cfgJson))
                {
                    rejectReason = "external controller unreachable";
                    return false;
                }

                Match modeMatch = Regex.Match(cfgJson, "\"mode\"\\s*:\\s*\"([^\"]+)\"", RegexOptions.IgnoreCase);
                string mode = modeMatch.Success ? modeMatch.Groups[1].Value : "";
                if (!string.Equals(mode, "global", StringComparison.OrdinalIgnoreCase))
                {
                    rejectReason = "external mode is '" + mode + "' (may route DIRECT China IP)";
                    return false;
                }

                string proxiesJson = HttpGetLocal("http://" + controller + "/proxies/GLOBAL", secret, 400);
                if (string.IsNullOrEmpty(proxiesJson))
                {
                    rejectReason = "cannot read GLOBAL proxy";
                    return false;
                }

                string current = ExtractJsonNowField(proxiesJson);
                for (int hop = 0; hop < 4 && !string.IsNullOrEmpty(current); hop++)
                {
                    if (string.Equals(current, "DIRECT", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(current, "REJECT", StringComparison.OrdinalIgnoreCase))
                    {
                        rejectReason = "external exit is " + current;
                        return false;
                    }

                    if (IsBannedNodeName(current))
                    {
                        rejectReason = "external node [" + current + "] is in unsupported region";
                        return false;
                    }

                    string nextJson = HttpGetLocal("http://" + controller + "/proxies/" + Uri.EscapeDataString(current), secret, 300);
                    if (string.IsNullOrEmpty(nextJson)) break;
                    string nextNow = ExtractJsonNowField(nextJson);
                    if (string.IsNullOrEmpty(nextNow) || nextNow == current) break;
                    current = nextNow;
                }

                if (string.IsNullOrEmpty(current))
                {
                    rejectReason = "empty external GLOBAL node";
                    return false;
                }

                return true;
            }
            catch (Exception ex)
            {
                rejectReason = ex.Message;
                return false;
            }
        }

        private static bool IsBannedNodeName(string nodeName)
        {
            if (string.IsNullOrWhiteSpace(nodeName)) return true;
            try
            {
                string pattern = _strictBannedFilter;
                if (pattern.StartsWith("(?i)", StringComparison.OrdinalIgnoreCase))
                    pattern = pattern.Substring(4);
                if (Regex.IsMatch(nodeName, pattern, RegexOptions.IgnoreCase))
                    return true;
            }
            catch
            {
                return true;
            }
            return false;
        }

        private static string ExtractJsonNowField(string json)
        {
            Match m = Regex.Match(json, "\"now\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"");
            if (!m.Success) return null;
            return Regex.Unescape(m.Groups[1].Value);
        }

        private static string HttpGetLocal(string url, string bearerSecret, int timeoutMs)
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(url);
                req.Method = "GET";
                req.Proxy = null;
                req.Timeout = timeoutMs;
                req.ReadWriteTimeout = timeoutMs;
                if (!string.IsNullOrEmpty(bearerSecret))
                {
                    req.Headers["Authorization"] = "Bearer " + bearerSecret;
                }
                using (var resp = (HttpWebResponse)req.GetResponse())
                using (var sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    return sr.ReadToEnd();
                }
            }
            catch
            {
                return null;
            }
        }

        private static int ReadVergeMixedPort()
        {
            try
            {
                string vergeYaml = Path.Combine(_vergeDataDir, "verge.yaml");
                if (!File.Exists(vergeYaml)) return DefaultVergePort;
                string content = ReadAllTextShared(vergeYaml);
                Match m = Regex.Match(content, @"(?m)^verge_mixed_port\s*:\s*(\d+)");
                if (m.Success)
                {
                    int port;
                    if (int.TryParse(m.Groups[1].Value, out port) && port > 0 && port < 65536 && port != BridgePort && port != InternalMihomoPort)
                    {
                        return port;
                    }
                }
            }
            catch { }
            return DefaultVergePort;
        }

        private static void EnsureInternalMihomoRunning()
        {
            if (_shuttingDown) return;

            lock (MihomoLock)
            {
                if (_mihomoProcess != null)
                {
                    try
                    {
                        if (!_mihomoProcess.HasExited)
                        {
                            return;
                        }
                    }
                    catch { }
                    _mihomoProcess = null;
                }

                try
                {
                    LoadOptionalSettings();
                    if (_autoBindPhysicalInterface && string.IsNullOrEmpty(_detectedPhysicalInterface))
                    {
                        _detectedPhysicalInterface = DetectPhysicalInterfaceName() ?? "";
                    }
                    SyncMihomoAssetsAndConfig();

                    if (!File.Exists(MihomoExePath))
                    {
                        string srcCore = DiscoverAnyMihomoCoreBinary();
                        if (!string.IsNullOrEmpty(srcCore) && File.Exists(srcCore))
                        {
                            CopyFileShared(srcCore, MihomoExePath);
                        }
                    }

                    if (!File.Exists(MihomoExePath) || !File.Exists(GeneratedConfigPath))
                    {
                        Log("Cannot start internal core: missing binary or config (core=" + File.Exists(MihomoExePath) + ", cfg=" + File.Exists(GeneratedConfigPath) + ").");
                        return;
                    }

                    var psi = new ProcessStartInfo
                    {
                        FileName = MihomoExePath,
                        Arguments = "-d \"" + MihomoDataDir + "\" -f \"" + GeneratedConfigPath + "\"",
                        WorkingDirectory = MihomoDataDir,
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        WindowStyle = ProcessWindowStyle.Hidden
                    };

                    Process proc;
                    lock (EnvSpawnLock)
                    {
                        proc = Process.Start(psi);
                    }

                    if (proc != null)
                    {
                        JobObjectHelper.Attach(proc);
                        _mihomoProcess = proc;
                        _lastAppliedSelection = "";
                        Log("Started internal fail-closed agy-mihomo.exe (PID " + proc.Id + ") on 127.0.0.1:" + InternalMihomoPort);
                    }
                }
                catch (Exception ex)
                {
                    Log("Failed to start agy-mihomo.exe: " + ex.Message);
                }
            }
        }

        private static void StopInternalMihomo(string reason)
        {
            lock (MihomoLock)
            {
                if (_mihomoProcess == null) return;
                try
                {
                    if (!_mihomoProcess.HasExited)
                    {
                        Log("Stopping internal agy-mihomo.exe (PID " + _mihomoProcess.Id + "): " + reason);
                        _mihomoProcess.Kill();
                        _mihomoProcess.WaitForExit(1500);
                    }
                }
                catch { }
                finally
                {
                    try { _mihomoProcess.Dispose(); } catch { }
                    _mihomoProcess = null;
                }
            }
        }

        private static bool TryRunNodeMultiSourceSync()
        {
            try
            {
                string[] scriptCandidates =
                {
                    Path.Combine(_proxyPanelDir, "lib", "sync-cli.mjs"),
                    Path.Combine(ProxyRootDir, "sync-cli.mjs")
                };
                string syncScript = null;
                foreach (string c in scriptCandidates)
                {
                    if (!string.IsNullOrWhiteSpace(c) && File.Exists(c))
                    {
                        syncScript = c;
                        break;
                    }
                }
                if (syncScript == null) return false;

                string args = "\"" + syncScript + "\" --sync-startup";
                if (_autoBindPhysicalInterface && !string.IsNullOrWhiteSpace(_detectedPhysicalInterface))
                {
                    args += " --iface \"" + _detectedPhysicalInterface.Replace("\"", "\\\"") + "\"";
                }

                var psi = new ProcessStartInfo
                {
                    FileName = "node",
                    Arguments = args,
                    WorkingDirectory = Path.GetDirectoryName(syncScript) ?? ProxyRootDir,
                    UseShellExecute = false,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };

                using (var p = Process.Start(psi))
                {
                    if (p == null) return false;
                    string stdout = p.StandardOutput.ReadToEnd();
                    string stderr = p.StandardError.ReadToEnd();
                    if (!p.WaitForExit(9000))
                    {
                        try { p.Kill(); } catch { }
                        Log("Multi-source sync-cli.mjs timed out.");
                        return false;
                    }
                    if (p.ExitCode == 0 && File.Exists(GeneratedConfigPath))
                    {
                        Log("Multi-source sync completed: " + stdout.Trim());
                        return true;
                    }
                    Log("Multi-source sync-cli.mjs exit=" + p.ExitCode + " err=" + stderr.Trim());
                    return false;
                }
            }
            catch (Exception ex)
            {
                Log("Multi-source sync skipped (" + ex.Message + "); falling back to C# builder.");
                return false;
            }
        }

        private static void SyncGeoAssets()
        {
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string[] geoDirs =
            {
                _vergeDataDir,
                Path.Combine(appData, "mihomo-party"),
                Path.Combine(appData, "clash-party"),
                Path.Combine(appData, "com.follow.clash"),
                Path.Combine(appData, "clash-nyanpasu"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".config", "clash")
            };

            string[] geoFiles = { "Country.mmdb", "geoip.dat", "geosite.dat" };
            foreach (string gf in geoFiles)
            {
                string dst = Path.Combine(MihomoDataDir, gf);
                foreach (string dir in geoDirs)
                {
                    if (string.IsNullOrWhiteSpace(dir)) continue;
                    string src = Path.Combine(dir, gf);
                    if (!File.Exists(src)) continue;
                    bool needCopy = !File.Exists(dst);
                    if (!needCopy)
                    {
                        var sInfo = new FileInfo(src);
                        var dInfo = new FileInfo(dst);
                        needCopy = sInfo.Length != dInfo.Length || Math.Abs((sInfo.LastWriteTimeUtc - dInfo.LastWriteTimeUtc).TotalSeconds) > 2;
                    }
                    if (needCopy)
                    {
                        try
                        {
                            CopyFileShared(src, dst);
                            File.SetLastWriteTimeUtc(dst, File.GetLastWriteTimeUtc(src));
                        }
                        catch { }
                    }
                    break;
                }
            }
        }

        private static void SyncMihomoAssetsAndConfig()
        {
            Directory.CreateDirectory(ProxyRootDir);
            Directory.CreateDirectory(MihomoDataDir);

            SyncGeoAssets();

            string srcCore = DiscoverAnyMihomoCoreBinary();
            if (!string.IsNullOrEmpty(srcCore) && File.Exists(srcCore))
            {
                bool copyCore = !File.Exists(MihomoExePath);
                if (!copyCore)
                {
                    var sCore = new FileInfo(srcCore);
                    var dCore = new FileInfo(MihomoExePath);
                    copyCore = sCore.Length != dCore.Length && string.Equals(Path.GetFileName(srcCore), "verge-mihomo.exe", StringComparison.OrdinalIgnoreCase);
                }
                if (copyCore)
                {
                    try { CopyFileShared(srcCore, MihomoExePath); } catch { }
                }
            }

            // 1. Primary path: unified Node.js multi-source compiler (Clash family + v2rayN + NekoBox + Hiddify + subscriptions + manual nodes)
            if (TryRunNodeMultiSourceSync())
            {
                return;
            }

            // 2. If panel already compiled a valid config previously, keep it rather than overwriting manual/multi-source nodes
            if (File.Exists(GeneratedConfigPath) && new FileInfo(GeneratedConfigPath).Length > 100)
            {
                return;
            }

            // 3. Legacy Clash YAML fallback
            string srcConfig = Path.Combine(_vergeDataDir, "clash-verge.yaml");
            if (!File.Exists(srcConfig))
            {
                srcConfig = Path.Combine(_vergeDataDir, "config.yaml");
            }
            if (File.Exists(srcConfig))
            {
                string rawYaml = ReadAllTextShared(srcConfig);
                string transformed = BuildStandaloneMihomoConfig(rawYaml);
                File.WriteAllText(GeneratedConfigPath, transformed, new UTF8Encoding(false));
                return;
            }

            // 4. Cold-start Fail-Closed empty config so core & panel start cleanly before first node is added
            string emptySafe = BuildColdStartFailClosedConfig();
            File.WriteAllText(GeneratedConfigPath, emptySafe, new UTF8Encoding(false));
        }

        private static string BuildColdStartFailClosedConfig()
        {
            var sb = new StringBuilder();
            AppendMihomoCommonHeader(sb);
            sb.AppendLine("proxies: []");
            sb.AppendLine("proxy-groups:");
            sb.AppendLine("  - name: " + OutboundGateGroup);
            sb.AppendLine("    type: select");
            sb.AppendLine("    proxies:");
            sb.AppendLine("      - REJECT");
            sb.AppendLine("  - name: " + SingleProbeGroup);
            sb.AppendLine("    type: select");
            sb.AppendLine("    proxies:");
            sb.AppendLine("      - REJECT");
            sb.AppendLine("rules:");
            sb.AppendLine("  - IP-CIDR,127.0.0.0/8,DIRECT,no-resolve");
            sb.AppendLine("  - IP-CIDR6,::1/128,DIRECT,no-resolve");
            sb.AppendLine("  - DOMAIN-SUFFIX,localhost,DIRECT");
            sb.AppendLine("  - MATCH," + OutboundGateGroup);
            return sb.ToString();
        }

        private static void AppendMihomoCommonHeader(StringBuilder sb)
        {
            sb.AppendLine("# Auto-generated by AntigravityProxyLauncher (Strict Fail-Closed Compliance Mode)");
            sb.AppendLine("mixed-port: " + InternalMihomoPort);
            sb.AppendLine("allow-lan: false");
            sb.AppendLine("bind-address: '127.0.0.1'");
            if (_autoBindPhysicalInterface)
            {
                string physNic = !string.IsNullOrEmpty(_detectedPhysicalInterface)
                    ? _detectedPhysicalInterface
                    : DetectPhysicalInterfaceName();
                if (!string.IsNullOrEmpty(physNic))
                {
                    _detectedPhysicalInterface = physNic;
                    sb.AppendLine("interface-name: '" + physNic.Replace("'", "''") + "'");
                }
            }
            sb.AppendLine("external-controller: '127.0.0.1:" + InternalControllerPort + "'");
            sb.AppendLine("mode: rule");
            sb.AppendLine("unified-delay: false");
            sb.AppendLine("ipv6: false");
            sb.AppendLine("tcp-concurrent: true");
            sb.AppendLine("disable-keep-alive: false");
            sb.AppendLine("keep-alive-idle: 15");
            sb.AppendLine("keep-alive-interval: 10");
            sb.AppendLine("tun:");
            sb.AppendLine("  enable: false");
            sb.AppendLine("listeners:");
            sb.AppendLine("  - name: agy-probe-in");
            sb.AppendLine("    type: mixed");
            sb.AppendLine("    port: " + ProbeListenerPort);
            sb.AppendLine("    listen: 127.0.0.1");
            sb.AppendLine("    proxy: \"" + SingleProbeGroup + "\"");
            sb.AppendLine("dns:");
            sb.AppendLine("  enable: true");
            sb.AppendLine("  ipv6: false");
            sb.AppendLine("  enhanced-mode: normal");
            sb.AppendLine("  default-nameserver:");
            sb.AppendLine("    - 223.5.5.5");
            sb.AppendLine("    - 119.29.29.29");
            sb.AppendLine("  proxy-server-nameserver:");
            sb.AppendLine("    - https://223.5.5.5/dns-query");
            sb.AppendLine("    - https://120.53.53.53/dns-query");
            sb.AppendLine("    - 223.5.5.5");
            sb.AppendLine("  nameserver:");
            sb.AppendLine("    - https://223.5.5.5/dns-query");
            sb.AppendLine("    - 223.5.5.5");
        }

        private static string DetectPhysicalInterfaceName()
        {
            try
            {
                const string virtualPattern = @"(Meta|Mihomo|Clash|Wintun|TUN|TAP|Hyper-V|vEthernet|vSwitch|WFP|QoS|Filter|Miniport|Loopback|VMware|VirtualBox|Tailscale|ZeroTier|Docker|WireGuard)";
                string fallback = null;
                foreach (NetworkInterface ni in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (ni.OperationalStatus != OperationalStatus.Up) continue;
                    if (ni.NetworkInterfaceType != NetworkInterfaceType.Ethernet &&
                        ni.NetworkInterfaceType != NetworkInterfaceType.GigabitEthernet &&
                        ni.NetworkInterfaceType != NetworkInterfaceType.Wireless80211)
                    {
                        continue;
                    }
                    string name = ni.Name ?? "";
                    string desc = ni.Description ?? "";
                    if (Regex.IsMatch(name, virtualPattern, RegexOptions.IgnoreCase) ||
                        Regex.IsMatch(desc, virtualPattern, RegexOptions.IgnoreCase))
                    {
                        continue;
                    }
                    bool hasRealGw = false;
                    foreach (GatewayIPAddressInformation gw in ni.GetIPProperties().GatewayAddresses)
                    {
                        if (gw.Address != null &&
                            gw.Address.AddressFamily == AddressFamily.InterNetwork &&
                            !IPAddress.Any.Equals(gw.Address) &&
                            !gw.Address.ToString().StartsWith("198.18.", StringComparison.Ordinal))
                        {
                            hasRealGw = true;
                            break;
                        }
                    }
                    if (!hasRealGw) continue;

                    if (ni.NetworkInterfaceType == NetworkInterfaceType.Ethernet ||
                        ni.NetworkInterfaceType == NetworkInterfaceType.GigabitEthernet)
                    {
                        return name;
                    }
                    if (fallback == null) fallback = name;
                }
                return fallback;
            }
            catch
            {
                return null;
            }
        }

        private static string BuildStandaloneMihomoConfig(string rawYaml)
        {
            var sb = new StringBuilder(rawYaml.Length + 2048);
            AppendMihomoCommonHeader(sb);

            string[] lines = rawYaml.Split(new[] { "\r\n", "\n" }, StringSplitOptions.None);
            bool skipBlock = false;
            bool emittedProxyGroups = false;

            string primaryExclude = _strictBannedFilter + "|移动|hy2";

            for (int i = 0; i < lines.Length; i++)
            {
                string line = lines[i];
                string trimmed = line.Trim();

                if (trimmed.Length == 0 || trimmed.StartsWith("#"))
                {
                    if (!skipBlock) sb.AppendLine(line);
                    continue;
                }

                bool isTopLevel = line.Length > 0 && line[0] != ' ' && line[0] != '\t' && line[0] != '-';
                if (isTopLevel)
                {
                    int colon = line.IndexOf(':');
                    if (colon > 0)
                    {
                        string key = line.Substring(0, colon).Trim();
                        if (string.Equals(key, "proxy-groups", StringComparison.OrdinalIgnoreCase))
                        {
                            skipBlock = true;
                            emittedProxyGroups = true;
                            EmitComplianceProxyGroups(sb, primaryExclude);
                            continue;
                        }
                        skipBlock = StrippedTopLevelKeys.Contains(key);
                        if (skipBlock)
                        {
                            continue;
                        }
                    }
                    else
                    {
                        skipBlock = false;
                    }
                }
                else if (skipBlock)
                {
                    continue;
                }

                sb.AppendLine(line);
            }

            if (!emittedProxyGroups)
            {
                EmitComplianceProxyGroups(sb, primaryExclude);
            }

            sb.AppendLine("rules:");
            sb.AppendLine("- IP-CIDR,127.0.0.0/8,DIRECT,no-resolve");
            sb.AppendLine("- IP-CIDR6,::1/128,DIRECT,no-resolve");
            sb.AppendLine("- DOMAIN-SUFFIX,localhost,DIRECT");
            sb.AppendLine("- MATCH," + OutboundGateGroup);

            return sb.ToString();
        }

        private static void EmitComplianceProxyGroups(StringBuilder sb, string primaryExclude)
        {
            sb.AppendLine("proxy-groups:");
            sb.AppendLine("- name: " + OutboundGateGroup);
            sb.AppendLine("  type: select");
            sb.AppendLine("  proxies:");
            sb.AppendLine("    - " + FastPrimaryGroup);
            sb.AppendLine("    - " + AutoFailoverGroup);
            sb.AppendLine("  include-all-proxies: true");
            sb.AppendLine("  exclude-filter: '" + _strictBannedFilter.Replace("'", "''") + "'");

            sb.AppendLine("- name: " + AutoFailoverGroup);
            sb.AppendLine("  type: fallback");
            sb.AppendLine("  url: 'https://generativelanguage.googleapis.com/$discovery/rest?version=v1beta'");
            sb.AppendLine("  expected-status: 200");
            sb.AppendLine("  interval: 240");
            sb.AppendLine("  lazy: false");
            sb.AppendLine("  proxies:");
            sb.AppendLine("    - " + FastPrimaryGroup);
            sb.AppendLine("    - " + SafeFallbackGroup);

            sb.AppendLine("- name: " + FastPrimaryGroup);
            sb.AppendLine("  type: url-test");
            sb.AppendLine("  url: 'https://generativelanguage.googleapis.com/$discovery/rest?version=v1beta'");
            sb.AppendLine("  expected-status: 200");
            sb.AppendLine("  interval: 240");
            sb.AppendLine("  tolerance: 60");
            sb.AppendLine("  lazy: false");
            sb.AppendLine("  include-all-proxies: true");
            sb.AppendLine("  filter: '" + _preferredIncludeFilter.Replace("'", "''") + "'");
            sb.AppendLine("  exclude-filter: '" + primaryExclude.Replace("'", "''") + "'");

            sb.AppendLine("- name: " + SafeFallbackGroup);
            sb.AppendLine("  type: url-test");
            sb.AppendLine("  url: 'https://generativelanguage.googleapis.com/$discovery/rest?version=v1beta'");
            sb.AppendLine("  expected-status: 200");
            sb.AppendLine("  interval: 300");
            sb.AppendLine("  tolerance: 80");
            sb.AppendLine("  lazy: true");
            sb.AppendLine("  include-all-proxies: true");
            sb.AppendLine("  exclude-filter: '" + _strictBannedFilter.Replace("'", "''") + "'");

            sb.AppendLine("- name: " + SingleProbeGroup);
            sb.AppendLine("  type: select");
            sb.AppendLine("  proxies:");
            sb.AppendLine("    - REJECT");
            sb.AppendLine("  include-all-proxies: true");
        }

        private static async Task AcceptLoopAsync(TcpListener listener)
        {
            while (!_shuttingDown)
            {
                TcpClient client = null;
                bool hadError = false;
                try
                {
                    client = await listener.AcceptTcpClientAsync().ConfigureAwait(false);
                    var accepted = client;
                    var ignored = Task.Run(() => HandleClientAsync(accepted));
                }
                catch
                {
                    if (client != null) { try { client.Close(); } catch { } }
                    if (_shuttingDown) break;
                    hadError = true;
                }
                if (hadError)
                {
                    await Task.Delay(50).ConfigureAwait(false);
                }
            }
        }

        private static async Task HandleClientAsync(TcpClient client)
        {
            TcpClient upstream = null;
            bool countedInternal = false;
            try
            {
                ConfigureSocketFast(client);

                if (!_forceIgnoreExternal && _useExternal)
                {
                    upstream = await TryConnectWithTimeoutAsync("127.0.0.1", _externalPort, 180).ConfigureAwait(false);
                    if (upstream == null)
                    {
                        _useExternal = false;
                        EnsureInternalMihomoRunning();
                    }
                }

                if (upstream == null)
                {
                    EnsureInternalMihomoRunning();
                    for (int attempt = 0; attempt < 80 && !_shuttingDown; attempt++)
                    {
                        upstream = await TryConnectWithTimeoutAsync("127.0.0.1", InternalMihomoPort, 150).ConfigureAwait(false);
                        if (upstream != null)
                        {
                            Interlocked.Increment(ref _activeInternalConnections);
                            countedInternal = true;
                            break;
                        }
                        if (attempt == 25) EnsureInternalMihomoRunning();
                        await Task.Delay(80).ConfigureAwait(false);
                    }
                }

                // Fail-Closed: NEVER connect directly if no verified proxy core is available
                if (upstream == null)
                {
                    return;
                }

                ConfigureSocketFast(upstream);
                NetworkStream cStream = client.GetStream();
                NetworkStream uStream = upstream.GetStream();

                Task t1 = PumpHalfCloseAsync(cStream, uStream, upstream.Client);
                Task t2 = PumpHalfCloseAsync(uStream, cStream, client.Client);
                await Task.WhenAll(t1, t2).ConfigureAwait(false);
            }
            catch
            {
            }
            finally
            {
                if (countedInternal)
                {
                    if (Interlocked.Decrement(ref _activeInternalConnections) <= 0)
                    {
                        _internalIdleSinceUtc = DateTime.UtcNow;
                    }
                }
                if (upstream != null) { try { upstream.Close(); } catch { } }
                try { client.Close(); } catch { }
            }
        }

        private static void ConfigureSocketFast(TcpClient tcp)
        {
            try
            {
                tcp.NoDelay = true;
                tcp.SendBufferSize = 65536;
                tcp.ReceiveBufferSize = 65536;
                tcp.Client.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.KeepAlive, true);
                byte[] ka = new byte[12];
                BitConverter.GetBytes((uint)1).CopyTo(ka, 0);
                BitConverter.GetBytes((uint)15000).CopyTo(ka, 4);
                BitConverter.GetBytes((uint)5000).CopyTo(ka, 8);
                tcp.Client.IOControl(IOControlCode.KeepAliveValues, ka, null);
            }
            catch { }
        }

        private static async Task PumpHalfCloseAsync(Stream src, Stream dst, Socket dstSocket)
        {
            byte[] buf = new byte[65536];
            try
            {
                while (true)
                {
                    int n = await src.ReadAsync(buf, 0, buf.Length).ConfigureAwait(false);
                    if (n <= 0) break;
                    await dst.WriteAsync(buf, 0, n).ConfigureAwait(false);
                }
            }
            catch
            {
            }
            finally
            {
                try { dstSocket.Shutdown(SocketShutdown.Send); } catch { }
            }
        }

        private static async Task<TcpClient> TryConnectWithTimeoutAsync(string host, int port, int timeoutMs)
        {
            var tcp = new TcpClient();
            try
            {
                Task connectTask = tcp.ConnectAsync(host, port);
                Task completed = await Task.WhenAny(connectTask, Task.Delay(timeoutMs)).ConfigureAwait(false);
                if (completed == connectTask && tcp.Connected && !connectTask.IsFaulted)
                {
                    return tcp;
                }
            }
            catch
            {
            }
            try { tcp.Close(); } catch { }
            return null;
        }

        private static bool TryProbeTcpSync(string host, int port, int timeoutMs)
        {
            using (var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp))
            {
                try
                {
                    IAsyncResult ar = socket.BeginConnect(host, port, null, null);
                    if (ar.AsyncWaitHandle.WaitOne(timeoutMs, false) && socket.Connected)
                    {
                        socket.EndConnect(ar);
                        return true;
                    }
                }
                catch
                {
                }
                finally
                {
                    try { socket.Close(); } catch { }
                }
            }
            return false;
        }

        private static string ReadAllTextShared(string path)
        {
            using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var sr = new StreamReader(fs, Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }

        private static void CopyFileShared(string src, string dst)
        {
            using (var inFs = new FileStream(src, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var outFs = new FileStream(dst, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                inFs.CopyTo(outFs);
            }
        }

        private static void Log(string message)
        {
            try
            {
                lock (LogLock)
                {
                    if (File.Exists(LogFilePath) && new FileInfo(LogFilePath).Length > 262144)
                    {
                        string bak = LogFilePath + ".old";
                        if (File.Exists(bak)) File.Delete(bak);
                        File.Move(LogFilePath, bak);
                    }
                    string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + message + Environment.NewLine;
                    File.AppendAllText(LogFilePath, line, Encoding.UTF8);
                }
            }
            catch
            {
            }
        }
    }
}
