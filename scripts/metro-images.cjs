// Metro 0.83 passes paths to image-size. Version 2 accepts only bytes.
const fs = require('node:fs');
for (const root of ['node_modules/metro','node_modules/@react-native/metro-config/node_modules/metro']) {
  const file = root + '/src/Assets.js';
  if (!fs.existsSync(file)) continue;
  const original = fs.readFileSync(file,'utf8');
  const patched = original.replace(
    '(0, _imageSize.default)(isImageInput)',
    "(0, _imageSize.default)(typeof isImageInput === 'string' ? _fs.default.readFileSync(isImageInput) : isImageInput)"
  );
  if (patched !== original) fs.writeFileSync(file,patched);
}
