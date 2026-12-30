'use strict';

/**
 * electron-builder afterPack hook:
 * Embeds assets/icon.ico and Windows PE version metadata into DeskList.exe using rcedit
 * without needing winCodeSign (avoids non-admin macOS symlink extraction errors on Windows).
 */
const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const exeName = `${context.packager.appInfo.productFilename}.exe`;
  const exePath = path.join(context.appOutDir, exeName);
  const icoPath = path.join(context.packager.projectDir, 'assets', 'icon.ico');
  if (!fs.existsSync(exePath) || !fs.existsSync(icoPath)) return;

  const { rcedit } = require('rcedit');
  const ver = context.packager.appInfo.version || '2.0.0';
  await rcedit(exePath, {
    icon: icoPath,
    'file-version': ver,
    'product-version': ver,
    'version-string': {
      CompanyName: 'CALEBY9',
      FileDescription: 'DeskList — 本地待办清单与桌面日历',
      ProductName: 'DeskList',
      InternalName: 'DeskList',
      OriginalFilename: exeName,
      LegalCopyright: 'Copyright (c) 2026 CALEBY9',
    },
  });
  console.log(`  • embedded icon & PE metadata via rcedit -> ${exeName}`);
};
