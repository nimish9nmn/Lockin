const fs = require('fs');
let content = fs.readFileSync('src-tauri/src/lib.rs', 'utf8');

// 1. Fix the migrations array (from line ~1665)
const targetStart = '                  CREATE TABLE IF NOT EXISTS lockin_settings_kv (';
const targetEnd = 'kind: tauri_plugin_sql::MigrationKind::Up,\n        }\n    ];';

const startIdx = content.indexOf(targetStart);
// Find the end index carefully, avoiding the duplicate
const endIdx = content.indexOf('];\n\n    let tracking_state', startIdx);

if (startIdx !== -1 && endIdx !== -1) {
    const fixedMigrations = `                  CREATE TABLE IF NOT EXISTS lockin_settings_kv (
                    k TEXT PRIMARY KEY,
                    v TEXT NOT NULL
                  );",
            kind: tauri_plugin_sql::MigrationKind::Up,
        }
    `;
    content = content.substring(0, startIdx) + fixedMigrations + content.substring(endIdx);
}

// 2. Fix all smart quotes and em dashes in the file!
content = content.replace(/”/g, '"');
content = content.replace(/“/g, '"');
content = content.replace(/—/g, '-');

// 3. Fix the specific prefixed string literal errors which might still have trailing non-breaking spaces before the quote
// Actually, they might be ” which is replaced to " above. But let's also fix non-breaking spaces again.
content = content.replace(/\xA0/g, ' ');
content = content.replace(/\\u2014/g, '-');

fs.writeFileSync('src-tauri/src/lib.rs', content);
console.log('Fixed lib.rs successfully');
