import { afterEach, describe, expect, it, vi } from 'vitest';
import { publicAsset } from './publicAsset';

describe('publicAsset', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('puts a picture under the build base, whether or not it was stored with a leading slash', () => {
    vi.stubEnv('BASE_URL', '/some-base/');
    expect(publicAsset('/arangkada_extracted_images/level3/no-entry-all-vehicles.png')).toBe(
      '/some-base/arangkada_extracted_images/level3/no-entry-all-vehicles.png'
    );
    expect(publicAsset('arangkada_extracted_images/level3/stop-sign-octagon.png')).toBe(
      '/some-base/arangkada_extracted_images/level3/stop-sign-octagon.png'
    );
  });

  it('is unchanged at the root base', () => {
    vi.stubEnv('BASE_URL', '/');
    expect(publicAsset('/signs/a.png')).toBe('/signs/a.png');
    expect(publicAsset('signs/a.png')).toBe('/signs/a.png');
  });

  it('leaves a full URL alone', () => {
    vi.stubEnv('BASE_URL', '/some-base/');
    for (const url of ['https://upload.wikimedia.org/a.svg', 'data:image/png;base64,AA', '//cdn.example/a.png']) {
      expect(publicAsset(url)).toBe(url);
    }
  });
});
