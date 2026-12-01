export function isWindowsPlatform(): boolean {
  return navigator.userAgent.includes("Windows NT");
}

export function isMacOSPlatform(): boolean {
  return navigator.userAgent.includes("Macintosh");
}
