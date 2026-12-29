/**
 * Whether the driver of a graphics card only imitates one on the processor. Windows does that on PCs without a card ("warp", also called Basic Render Driver).
 * It is many times slower than the app's own work on the processor.
 */
export const imitated = (driver: string): boolean => /swiftshader|llvmpipe|basic render|software|\bwarp\b/i.test(driver);
