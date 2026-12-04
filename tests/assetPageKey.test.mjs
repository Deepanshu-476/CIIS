import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalAssetPageKey } from '../src/utils/assetPageKey.js';

test('legacy asset page aliases resolve to the company asset catalog key', () => {
  for (const value of ['company-assets', 'companyAssets', 'asset-management', '/ciisUser/asset-management', '/Ciis-network/company-assets/']) {
    assert.equal(canonicalAssetPageKey(value), 'company-assets');
  }
  assert.equal(canonicalAssetPageKey('/ciisUser/emp-assets'), '/ciisUser/emp-assets');
  assert.equal(canonicalAssetPageKey('my-assets'), 'my-assets');
});
