/**
 * Whether the driver of a graphics card only imitates one on the processor. Windows does that on PCs without a card ("warp", also called Basic Render Driver).
 * It is many times slower than the app's own work on the processor.
 */
export const imitated = (driver: string): boolean => /swiftshader|llvmpipe|basic render|software|\bwarp\b/i.test(driver);

/** Name of a graphics card as people know it, out of what its driver says. */
export function cardName(said: string): string {
  if (imitated(said)) return 'Processor';
  const inner = /^ANGLE \([^,]+, (.+), [^,]+\)$/.exec(said)?.[1] ?? said;
  return inner.replace(/\s*\(0x[0-9a-f]+\).*$/i, '').replace(/ (Direct3D|OpenGL|Vulkan).*$/i, '').replace(/\((R|TM)\)/gi, '').replace(/\s+/g, ' ').trim();
}

const MAKERS: Record<string, string> = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', qualcomm: 'Qualcomm', arm: 'ARM' };

/**
 * Name of the card that WebGPU works on. WebGPU mostly tells only the code name of its chip ("lovelace"), so the name comes from what the driver tells WebGL,
 * unless that is a card of another maker, as laptops often have two.
 */
export function adapterName({ vendor, description }: Pick<GPUAdapterInfo, 'vendor' | 'architecture' | 'description'>, said: string): string {
  if (description) return cardName(description);
  if (!vendor) return 'Graphics card';
  const name = cardName(said);
  return name.toLowerCase().includes(vendor.toLowerCase()) ? name : `${MAKERS[vendor] ?? vendor} graphics card`;
}
