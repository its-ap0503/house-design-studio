import { describe, expect, it } from 'vitest';
import { adapterName, cardName, imitated } from '@/render/gpu/imitated';

// What drivers really say, read in Chrome and Edge on Windows.
const RTX = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4050 Laptop GPU (0x000028E1) Direct3D11 vs_5_0 ps_5_0, D3D11)';
const RADEON = 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001681) Direct3D11 vs_5_0 ps_5_0, D3D11)';
const IRIS = 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11)';

describe('names of graphics cards', () => {
  it('are the ones people know, without the noise of the driver', () => {
    expect([RTX, RADEON, IRIS].map(cardName)).toEqual(['NVIDIA GeForce RTX 4050 Laptop GPU', 'AMD Radeon Graphics', 'Intel Iris Xe Graphics']);
  });

  it('are the processor where a card is only imitated', () => {
    expect(cardName('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)')).toBe('Processor');
    // What Windows says on a PC without a card: once for the 3D view, once for tracing pictures.
    expect(cardName('ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('Processor');
    expect(imitated('microsoft warp ')).toBe(true);
    expect(imitated('nvidia lovelace ')).toBe(false);
  });

  it('are given for the card that traces pictures, not the code name of its chip', () => {
    expect(adapterName({ vendor: 'nvidia', architecture: 'lovelace', description: '' }, RTX)).toBe('NVIDIA GeForce RTX 4050 Laptop GPU');
  });

  it('are not taken from the other card of a laptop with two', () => {
    expect(adapterName({ vendor: 'nvidia', architecture: 'lovelace', description: '' }, RADEON)).toBe('NVIDIA graphics card');
  });

  it('come from the browser itself where it tells', () => {
    expect(adapterName({ vendor: 'amd', architecture: 'rdna-2', description: 'AMD Radeon RX 6600' }, '')).toBe('AMD Radeon RX 6600');
  });

  it('stay plain when nobody tells anything', () => {
    expect(adapterName({ vendor: '', architecture: '', description: '' }, '')).toBe('Graphics card');
  });
});
