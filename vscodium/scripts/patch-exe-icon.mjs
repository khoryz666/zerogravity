import { rcedit } from 'rcedit';

const [exePath, icoPath] = process.argv.slice(2);
if (!exePath || !icoPath) {
  console.error('Usage: node patch-exe-icon.mjs <exePath> <icoPath>');
  process.exit(1);
}

await rcedit(exePath, {
  icon: icoPath,
  'version-string': {
    ProductName: 'Zerogravity',
    FileDescription: 'Zerogravity IDE',
    OriginalFilename: 'Zerogravity.exe',
    InternalName: 'Zerogravity',
  },
});
console.log(`[Zerogravity] Embedded PE icon & metadata into ${exePath}`);
