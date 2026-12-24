const fs = require('node:fs');

const gradlePath = 'android/app/build.gradle';
let g = fs.readFileSync(gradlePath, 'utf8');

const appVersion = (process.env.APP_VERSION || '1.2.0').replace(/^v/i, '');
const appVersionCode = parseInt(process.env.APP_VERSION_CODE || '10200', 10) || 10200;

const startIdx = g.indexOf('buildTypes');
if (startIdx === -1) {
  throw new Error('buildTypes block not found in android/app/build.gradle');
}

const openBrace = g.indexOf('{', startIdx);
let depth = 0;
let endIdx = -1;
for (let i = openBrace; i < g.length; i++) {
  if (g[i] === '{') depth++;
  else if (g[i] === '}') {
    depth--;
    if (depth === 0) {
      endIdx = i + 1;
      break;
    }
  }
}

if (endIdx === -1) {
  throw new Error('Unbalanced buildTypes braces in android/app/build.gradle');
}

const signingBlock = [
  'signingConfigs {',
  '        release {',
  '            storeFile file("release.keystore")',
  '            storePassword System.getenv("KEYSTORE_PASS")',
  '            keyAlias System.getenv("KEY_ALIAS")',
  '            keyPassword System.getenv("KEYSTORE_PASS")',
  '        }',
  '    }',
  '    buildTypes {',
  '        release {',
  '            signingConfig signingConfigs.release',
  '            minifyEnabled true',
  '            shrinkResources true',
  '            crunchPngs true',
  '            proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"',
  '        }',
  '    }',
].join('\n');

g = g.slice(0, startIdx) + signingBlock + g.slice(endIdx);
g = g.replace(/versionCode\s+\d+/, `versionCode ${appVersionCode}`);
g = g.replace(/versionName\s+"[^"]+"/, `versionName "${appVersion}"`);
if (!g.includes('androidx.biometric:biometric')) {
  g = g.replace(
    /dependencies\s*\{/,
    'dependencies {\n    implementation "androidx.biometric:biometric:1.1.0"'
  );
}
fs.writeFileSync(gradlePath, g, 'utf8');

const proguardPath = 'android/app/proguard-rules.pro';
const keepRules = `
# Keep AD Rusty WebView JavascriptInterface bridge & native classes intact under R8
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.adrusty.companion.** { *; }
-keepclassmembers class com.adrusty.companion.** { *; }
`;
let existingProguard = fs.existsSync(proguardPath) ? fs.readFileSync(proguardPath, 'utf8') : '';
if (!existingProguard.includes('com.adrusty.companion')) {
  fs.writeFileSync(proguardPath, existingProguard + '\n' + keepRules, 'utf8');
}

console.log(
  \`Patched android/app/build.gradle with v\${appVersion} (code \${appVersionCode}), BiometricPrompt, R8 release signing & shrinking\`
);
