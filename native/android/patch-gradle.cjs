const fs = require('node:fs');

const gradlePath = 'android/app/build.gradle';
let g = fs.readFileSync(gradlePath, 'utf8');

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
g = g.replace(/versionCode\s+\d+/, 'versionCode 10100');
g = g.replace(/versionName\s+"[^"]+"/, 'versionName "1.1.0"');
fs.writeFileSync(gradlePath, g, 'utf8');
console.log('Patched android/app/build.gradle with v1.1.0, R8 release signing & shrinking');
