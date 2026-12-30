"""Verify packaged mobile assets. Run after building the requested release files."""
import argparse
import os
import plistlib
import re
import subprocess
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--android", action="store_true", help="Check Gradle release outputs")
parser.add_argument("--signed", action="store_true", help="Check local Play bundle and test APK")
parser.add_argument("--ios", type=Path, nargs="+", help="Paths to compiled InviteAll.app directories")
args = parser.parse_args()
if not (args.android or args.signed or args.ios):
    parser.error("Choose --android, --signed or --ios")

assets = {p.relative_to("web").as_posix(): p.read_bytes() for p in Path("web").rglob("*")
          if p.is_file() and not p.name.startswith(".")}


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def compare(read):
    for path, data in assets.items():
        require(read(path) == data, f"Stale asset {path}")


def command(*argv):
    return subprocess.check_output(argv, text=True)


require(re.fullmatch(r'const activation = (null|\{"mode":"live",.*\});\s*',
                     assets["activation.js"].decode()), "Refusing test activation configuration")
if args.android or args.signed:
    gradle = Path("android/build.gradle").read_text().replace("'", '"')
    code = re.search(r'versionCode = (\d+)', gradle)[1]
    version = re.search(r'versionName = "([^"]+)"', gradle)[1]
    sdk = re.search(r'targetSdk = (\d+)', gradle)[1]
    build_tools = re.search(r'buildToolsVersion = "([^"]+)"', gradle)[1]
    tools = Path(os.environ["ANDROID_HOME"]) / "build-tools" / build_tools
    pairs = []
    if args.android:
        base = Path("build/gradle/outputs")
        pairs.append((base / "bundle/release/InviteAll-release.aab",
                      base / "apk/release/InviteAll-release-unsigned.apk"))
    if args.signed:
        aab, apk = Path("build/InviteAll.aab"), Path("build/Play-test.apk")
        subprocess.run([tools / "apksigner", "verify", apk], check=True)
        result = command("jarsigner", "-J-Duser.language=en", "-verify", aab)
        require("jar verified." in result, "AAB signature verification failed")
        pairs.append((aab, apk))
    for aab, apk in pairs:
        manifest = command(tools / "aapt", "dump", "badging", apk)
        for field in [f"name='app.inviteall.mobile' versionCode='{code}' versionName='{version}'",
                      f"targetSdkVersion:'{sdk}'", "name='android.permission.READ_CONTACTS' maxSdkVersion='36'"]:
            require(field in manifest, f"Missing release manifest field {field}")
        require("application-debuggable" not in manifest, "Debuggable release")
        for path, prefix in [(apk, "assets/"), (aab, "base/assets/")]:
            with ZipFile(path) as archive:
                require(archive.testzip() is None, f"Damaged archive {path}")
                compare(lambda name: archive.read(prefix + name))
                fragments = [archive.read(n).decode().strip() for n in archive.namelist()
                             if n.endswith("META-INF/androidx.fragment_fragment.version")]
                require(len(fragments) == 1 and re.fullmatch(r'\d+\.\d+\.\d+', fragments[0])
                        and tuple(map(int, fragments[0].split("."))) >= (1, 9, 2),
                        f"Check packaged AndroidX Fragment {fragments}")
                print(path, version, code, "API", sdk, "Fragment", fragments[0], len(assets), "matching assets")

if args.ios:
    ios_version = plistlib.loads(Path("ios/Info.plist").read_bytes())
for app in args.ios or []:
    info = plistlib.loads((app / "Info.plist").read_bytes())
    require(info["CFBundleIdentifier"] == "app.inviteall.mobile", "Unexpected bundle identifier")
    for key in ["CFBundleShortVersionString", "CFBundleVersion"]:
        require(info[key] == ios_version[key], f"Stale iOS {key} in {app}")
    for key in ["NSContactsUsageDescription", "NSFaceIDUsageDescription", "NSPhotoLibraryUsageDescription"]:
        require(info.get(key), f"Missing usage description {key}")
    compare(lambda name: (app / "web" / name).read_bytes())
    print(app, info["CFBundleShortVersionString"], info["CFBundleVersion"], len(assets), "matching assets")
