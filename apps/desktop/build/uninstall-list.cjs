const fs = require('node:fs');
const path = require('node:path');

// Generate an explicit delete list from this build. Never recursively remove
// the installation directory, which can also contain the user's own files.
exports.default = async ({ appOutDir, electronPlatformName }) => {
  if (electronPlatformName !== 'win32') return;
  const lines = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || /["$\r\n]/.test(entry.name)) throw Error('Unsupported Windows package entry');
      const full = path.join(dir, entry.name);
      const rel = path.relative(appOutDir, full).split(path.sep).join('\\');
      if (entry.isDirectory()) walk(full);
      lines.push('  ' + (entry.isDirectory() ? 'RMDir' : 'Delete') + ' "$INSTDIR\\' + rel + '"');
    }
  }
  walk(appOutDir);
  const out = path.resolve(__dirname, '../../../out');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'uninstall-files.nsh'), lines.join('\n') + '\n');
};
