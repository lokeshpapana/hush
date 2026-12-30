from pathlib import Path
import tempfile
import unittest
from native_apps import NativeLauncher, NativeAppError, validate_app_request

OK = {"type":"open_app","version":1,"app":"calculator","pairingCode":"fixture-pairing-123","consent":{"confirmed":True,"app":"calculator","localOnly":True}}

class TestNativeApps(unittest.TestCase):
    def test_exact_request(self):
        self.assertEqual(validate_app_request(OK), "calculator")
        for delta in [{"app":"cmd"}, {"app":"C:\\Windows\\System32\\cmd.exe"}, {"app":"calculator & cmd"}, {"args":["/c"]}, {"consent":{"confirmed":True,"app":"notepad","localOnly":True}}, {"consent":{"confirmed":1,"app":"calculator","localOnly":True}}, {"version":True}]:
            with self.assertRaises(NativeAppError):
                validate_app_request({**OK,**delta})
    def test_exact_path_no_shell_and_rate(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d); (root/"calc.exe").touch(); (root/"notepad.exe").touch()
            calls=[]; t=[100.]
            class Proc: pid=123
            def start(args,**kw):
                calls.append((args,kw));return Proc()
            tool=NativeLauncher(system_directory=lambda:root,start=start,clock=lambda:t[0])
            r=tool.open("calculator")
            self.assertEqual(r["status"],"launch_requested")
            self.assertEqual(calls[0][0],[str(root/"calc.exe")])
            self.assertIs(calls[0][1]["shell"],False)
            self.assertEqual(calls[0][1]["cwd"],str(root))
            self.assertEqual(tool.open("notepad")["pid"],123)
            with self.assertRaises(NativeAppError):tool.open("calculator")
            self.assertEqual(len(calls),2)
            t[0]+=60.1
            self.assertTrue(tool.open("calculator")["ok"])
    def test_missing_link_and_bad_process(self):
        with tempfile.TemporaryDirectory() as d,tempfile.TemporaryDirectory() as other:
            root=Path(d); external=Path(other)/"calc.exe";external.touch()
            tool=NativeLauncher(system_directory=lambda:root,start=lambda *a,**kw:None)
            with self.assertRaises(NativeAppError):tool.open("calculator")
            try:(root/"calc.exe").symlink_to(external)
            except OSError:self.skipTest("symlink creation unavailable")
            with self.assertRaises(NativeAppError):tool.open("calculator")
    def test_bad_process_independent_of_symlink(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);(root/"calc.exe").touch()
            tool=NativeLauncher(system_directory=lambda:root,start=lambda *a,**kw:None)
            with self.assertRaises(NativeAppError):tool.open("calculator")

if __name__ == "__main__":unittest.main()
