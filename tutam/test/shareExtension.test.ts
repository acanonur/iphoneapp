import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import appJson from '../app.json';
import { redirectSystemPath } from '../app/+native-intent';

/** The share menu is one feature in three languages. What they have to agree on stands in each of them. */
const read = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');
const swift = read('plugins/share-extension/ShareViewController.swift');
const files = read('src/share/files.ts');

describe('the share extension', () => {
  it('writes into the folder that the app reads', () => {
    const appGroup = `group.${appJson.expo.ios.bundleIdentifier}`;
    expect(swift).toContain(`appGroup = "${appGroup}"`);
    expect(files).toContain(`APP_GROUP = '${appGroup}'`);
    expect(swift).toContain('appendingPathComponent("inbox"');
    expect(files).toContain(`new Directory(container, 'inbox')`);
  });

  it('writes the parts that the app reads', () => {
    const item = swift.slice(swift.indexOf('struct SharedItem'), swift.indexOf('var isEmpty'));
    const parts = [...item.matchAll(/var (\w+)/g)].map((part) => part[1]);
    expect(parts).toEqual(['version', 'url', 'text', 'title', 'html', 'createdAt']);
  });

  it('is found by the names in its Info.plist', () => {
    const plist = read('plugins/share-extension/Info.plist');
    expect(plist).toContain('$(PRODUCT_MODULE_NAME).ShareViewController');
    expect(swift).toMatch(/^final class ShareViewController: UIViewController/m);
    expect(plist).toContain('<string>RecipePreprocessor</string>');
    expect(read('plugins/share-extension/RecipePreprocessor.js')).toContain('var ExtensionPreprocessingJS =');
  });
});

describe('redirectSystemPath', () => {
  const link = /callback = "([^"]+)"/.exec(swift)![1]!;

  it('keeps the router away from the link of the extension', () => {
    expect(redirectSystemPath({ path: link, initial: true })).toBe('/');
    expect(redirectSystemPath({ path: link, initial: false })).toBeNull();
    expect(read('src/share/ShareListener.tsx')).toContain(`startsWith('${link}')`);
  });

  it('leaves other links alone', () => {
    expect(redirectSystemPath({ path: 'tutam://recipe/kisir', initial: false })).toBe('tutam://recipe/kisir');
    expect(redirectSystemPath({ path: '/shopping', initial: true })).toBe('/shopping');
  });
});
