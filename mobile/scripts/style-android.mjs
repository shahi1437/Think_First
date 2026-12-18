// `cap add android` creates the native project from a template, so its colours are set here.
import fs from "node:fs";

const file = new URL("../android/app/src/main/res/values/styles.xml", import.meta.url);
const styles = fs.readFileSync(file, "utf8");
const start = '<style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">';
if (!styles.includes(start)) throw new Error("The Android template changed: no AppTheme.NoActionBar.");
fs.writeFileSync(
  file,
  styles.replace(
    start,
    `${start}
        <item name="android:statusBarColor">#0B1120</item>
        <item name="android:navigationBarColor">#0B1120</item>`,
  ),
);
console.log("[mobile] Android bar colours set");
