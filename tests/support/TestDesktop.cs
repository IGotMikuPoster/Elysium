// Launch the local Electron test fixture on a temporary Win32 desktop.
// This helper never selects the new desktop as the user's input desktop.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.ComponentModel;

internal static class TestDesktop {
    const uint ReadObjects = 1, CreateWindow = 2, Enumerate = 64;
    const int UseStdHandles = 0x100;
    const uint NoConsole = 0x08000000;
    const uint Infinite = 0xffffffff;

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
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out int code);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

    static int Run(string name, string[] args) {
        string binary = Path.GetFullPath(@"node_modules\electron\dist\electron.exe");
        if (!File.Exists(binary) || Array.IndexOf(args, "tests/support/window.cjs") < 0) return 2;
        var line = new StringBuilder("\"" + binary + "\"");
        foreach (string arg in args) {
            if (arg.Contains("\"") || arg.EndsWith("\\")) return 2;
            line.Append(" \"").Append(arg).Append("\"");
        }
        var config = new Startup {
            cb = Marshal.SizeOf(typeof(Startup)), desktop = name, flags = UseStdHandles,
            input = GetStdHandle(-10), output = GetStdHandle(-11), error = GetStdHandle(-12)
        };
        Child child;
        if (!CreateProcess(binary, line, IntPtr.Zero, IntPtr.Zero, true, NoConsole, IntPtr.Zero, null, ref config, out child))
            throw new Win32Exception();
        CloseHandle(child.thread);
        try {
            int code;
            if (WaitForSingleObject(child.process, Infinite) != 0 || !GetExitCodeProcess(child.process, out code)) return 3;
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
