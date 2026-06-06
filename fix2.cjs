const fs = require('fs');
let content = fs.readFileSync('src-tauri/src/lib.rs', 'utf8');

const targetStr = `        for tag in lock.tag.split(',') {
            let t = tag.trim().to_lowercase();
            if t.is_empty() {
                continue;
            }
            if lower_title.contains(&t) {
                maybe_block(handle, lockin_state, ca, "title", &t).await;
                return;
            }
        }`;

const replacementStr = `        for group in lock.tag.split(',') {
            let g = group.trim().to_lowercase();
            if g.is_empty() {
                continue;
            }
            let and_terms: Vec<&str> = g.split('+').map(|s| s.trim()).filter(|s| !s.is_empty()).collect();
            if !and_terms.is_empty() && and_terms.iter().all(|term| lower_title.contains(term)) {
                maybe_block(handle, lockin_state, ca, "title", &g).await;
                return;
            }
        }`;

// Replace ignoring line endings
const escapeRegex = (s) => s.replace(/[.*+?^$\\{\\}()|[\\]\\\\]/g, '\\\\$&');
const targetRegex = new RegExp(escapeRegex(targetStr).replace(/\\r?\\n/g, '\\r?\\n'), 'g');

content = content.replace(targetRegex, replacementStr);
fs.writeFileSync('src-tauri/src/lib.rs', content);
console.log('Rust backend tags updated');
