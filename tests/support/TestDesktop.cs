// Launch the local test fixture on a temporary Win32 desktop.
// This helper never selects the new desktop as the user's input desktop.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.ComponentModel;

internal static class TestDesktop {
    const uint ReadObjects = 1, CreateWindow = 2, Enumerate = 64;
    const int UseStdHandles = 0x100, UseShowWindow = 1;
    const uint NoConsole = 0x08000000;
    const uint Infinite = 0xffffffff, WaitTimeout = 258;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Startup {
        internal int cb;
        internal string reserved, desktop, title;
        internal int x, y, width, height, cols, rows, attributes, flags;
        internal short show, reservedSize;
        internal IntPtr reservedBytes, input, output, error;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Child {
        internal IntPtr process, thread;
        internal int pid, tid;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr OpenDesktop(string name, int flags, bool inherit, uint access);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
    delegate bool Visit(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumDesktopWindows(IntPtr desktop, Visit visit, IntPtr data);
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int id);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcess(string app, StringBuilder line, IntPtr processAttributes, IntPtr threadAttributes,
        bool inherit, uint flags, IntPtr env, string directory, ref Startup startup, out Child child);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process, uint code);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out int code);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

    static int Run(string name, string[] args) {
#if INSTALLER_TEST
        string folder = AppDomain.CurrentDomain.BaseDirectory;
        if (!folder.StartsWith(Path.GetFullPath(@".tmp\installer-"), StringComparison.OrdinalIgnoreCase)) return 2;
        string target = Path.Combine(folder, "Elysium Browser");
        if (args.Length != 1) return 2;
        bool remove = args[0] == "--uninstall";
        if (!remove && !System.Text.RegularExpressions.Regex.IsMatch(args[0], @"^\d+\.\d+\.\d+$")) return 2;
        string binary = remove ? Path.Combine(target, "Uninstall.exe")
            : Path.GetFullPath(@"release\Elysium-" + args[0] + "-Setup-x64.exe");
        // NSIS requires both destination overrides to be last and unquoted, even with spaces.
        var line = new StringBuilder("\"" + binary + "\" /S /NOINTEGRATION " + (remove ? "_?=" : "/D=") + target);
        return Start(name, binary, line, true);
#else
        string binary = Path.GetFullPath(@"node_modules\electron\dist\electron.exe");
        if (!File.Exists(binary) || Array.IndexOf(args, "tests/support/window.cjs") < 0) return 2;
        var line = new StringBuilder("\"" + binary + "\"");
        foreach (string arg in args) {
            if (arg.Contains("\"") || arg.EndsWith("\\")) return 2;
            line.Append(" \"").Append(arg).Append("\"");
        }
        return Start(name, binary, line, false);
#endif
    }

    static int Start(string name, string binary, StringBuilder line, bool installer) {
        var config = new Startup {
            cb = Marshal.SizeOf(typeof(Startup)), desktop = name, flags = UseStdHandles,
            input = GetStdHandle(-10), output = GetStdHandle(-11), error = GetStdHandle(-12)
        };
        if (installer) config.flags |= UseShowWindow; // SW_HIDE
        Child child;
        if (!CreateProcess(binary, line, IntPtr.Zero, IntPtr.Zero, true, NoConsole, IntPtr.Zero, null, ref config, out child))
            throw new Win32Exception();
        CloseHandle(child.thread);
        try {
            int code;
            uint result = WaitForSingleObject(child.process, installer ? 180000U : Infinite);
            if (installer && result == WaitTimeout) {
                TerminateProcess(child.process, 3);
                throw new TimeoutException("Silent installer did not finish.");
            }
            if (result != 0 || !GetExitCodeProcess(child.process, out code)) return 3;
            return code;
        } finally { CloseHandle(child.process); }
    }

    static int Main(string[] args) {
        string name = Environment.GetEnvironmentVariable("ELYSIUM_TEST_DESKTOP");
        if (name == null || !name.StartsWith("ElysiumTest-")) return 2;
        bool check = args.Length == 2 && args[0] == "--verify-window";
        IntPtr desktop = check
            ? OpenDesktop(name, 0, false, ReadObjects | Enumerate)
            : CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, ReadObjects | Enumerate | CreateWindow, IntPtr.Zero);
        if (desktop == IntPtr.Zero) {
            Console.Error.WriteLine("Test desktop unavailable: " + new Win32Exception().Message);
            return 4;
        }
        try {
            if (!check) return Run(name, args);
            var expected = new IntPtr(long.Parse(args[1]));
            bool found = false;
            EnumDesktopWindows(desktop, (hwnd, data) => {
                if (hwnd == expected) found = true;
                return !found;
            }, IntPtr.Zero);
            return found ? 0 : 5;
        } catch (Exception error) {
            Console.Error.WriteLine(error.Message);
            return 6;
        } finally { CloseDesktop(desktop); }
    }
}
