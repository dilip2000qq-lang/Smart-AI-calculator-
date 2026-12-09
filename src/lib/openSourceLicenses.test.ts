import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LICENSE_TEXTS, OPEN_SOURCE_PACKAGES } from './openSourceLicenses.ts';
import { OpenSourceSoftwarePage } from '../components/OpenSourceSoftwarePage.tsx';

test('OPEN_SOURCE_PACKAGES matches package.json and installed license files exactly', () => {
  const rootPkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };

  const expectedDeps = {
    ...(rootPkg.dependencies ?? {}),
    ...(rootPkg.devDependencies ?? {}),
  };

  const catalogByName = new Map(OPEN_SOURCE_PACKAGES.map((p) => [p.name, p]));
  assert.equal(OPEN_SOURCE_PACKAGES.length, Object.keys(expectedDeps).length);

  for (const [pkgName, declaredRange] of Object.entries(expectedDeps)) {
    const entry = catalogByName.get(pkgName);
    assert.ok(entry, `Missing open-source entry for ${pkgName}`);
    assert.equal(entry.declaredRange, declaredRange, `Range mismatch for ${pkgName}`);
    const expectedGroup = rootPkg.dependencies && pkgName in rootPkg.dependencies ? 'runtime' : 'development';
    assert.equal(entry.group, expectedGroup, `Group mismatch for ${pkgName}`);
    const licText = LICENSE_TEXTS[entry.license];
    assert.ok(licText && licText.paragraphs.length > 0, `Missing license paragraphs for ${entry.license}`);
    assert.ok(entry.licenseName.trim().length > 0, `Missing readable licenseName for ${pkgName}`);
    assert.ok(entry.purpose.trim().length > 0, `Missing readable purpose for ${pkgName}`);

    const pkgDir = path.resolve(process.cwd(), 'node_modules', ...pkgName.split('/'));
    if (fs.existsSync(pkgDir)) {
      const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')) as {
        version?: string;
        license?: string;
      };
      assert.equal(entry.installedVersion, pkgJson.version, `Installed version mismatch for ${pkgName}`);
      assert.equal(entry.license, pkgJson.license, `License mismatch for ${pkgName}`);
      for (const file of entry.licenseFiles) {
        assert.equal(
          fs.existsSync(path.join(pkgDir, file)),
          true,
          `Expected license file ${file} in ${pkgDir}`
        );
      }
    }
  }
});

test('OpenSourceSoftwarePage renders clean user-friendly cards without raw code or technical jargon', () => {
  const markup = renderToStaticMarkup(
    React.createElement(OpenSourceSoftwarePage, { onBackToCalculator: () => {} })
  );

  assert.match(markup, /Open Source Software/);
  assert.match(markup, /Back to Calculator/);
  assert.match(markup, /Application Libraries/);
  assert.match(markup, /Build &amp; Supporting Tools/);
  assert.match(markup, /Apache License 2\.0/);
  assert.match(markup, /MIT License/);
  assert.match(markup, /ISC License/);
  assert.match(markup, /BSD 2-Clause License/);

  // Ensure no raw code blocks, monospace code tags, package.json, or source-code markers appear
  assert.equal(markup.includes('<pre'), false);
  assert.equal(markup.includes('<code'), false);
  assert.equal(markup.includes('font-mono'), false);
  assert.equal(markup.includes('package.json'), false);
  assert.equal(markup.includes('Verified files:'), false);
});
