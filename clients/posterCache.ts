import * as FileSystem from 'expo-file-system/legacy';

const pending = new Map<string, Promise<string>>();
const resolved = new Map<string, string>();
const waiting: (() => void)[] = [];
let running = 0;

function cacheKey(url: string): string {
  let first = 2166136261;
  let second = 5381;
  for (let index = 0; index < url.length; index++) {
    first = Math.imul(first ^ url.charCodeAt(index), 16777619);
    second = Math.imul(second, 33) ^ url.charCodeAt(index);
  }
  return `${(first >>> 0).toString(36)}-${(second >>> 0).toString(36)}-${url.length}`;
}

async function cachePoster(url: string): Promise<string> {
  if (!/^https?:\/\//i.test(url) || !FileSystem.cacheDirectory) return url;
  if (running >= 4) await new Promise<void>(resolve => waiting.push(resolve));
  else running++;
  try {
    const directory = `${FileSystem.cacheDirectory}library-posters/`;
    const path = `${directory}${cacheKey(url)}.img`;
    const existing = await FileSystem.getInfoAsync(path);
    if (existing.exists && !existing.isDirectory && existing.size > 0) return path;
    await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
    // Partial responses must never be reused as cached posters after an interruption.
    const temporary = `${path}.partial`;
    const result = await FileSystem.downloadAsync(url, temporary, { sessionType: FileSystem.FileSystemSessionType.FOREGROUND });
    if (result.status < 200 || result.status >= 300) return url;
    const file = await FileSystem.getInfoAsync(temporary);
    if (!file.exists || file.isDirectory || file.size <= 0) return url;
    await FileSystem.moveAsync({ from: temporary, to: path });
    return path;
  } catch {
    // Native/browser image loading remains the fallback if disk caching is unavailable.
    return url;
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

export function getCachedPoster(url: string): Promise<string> {
  const existing = pending.get(url);
  if (existing) return existing;
  const result = cachePoster(url).then(localUri => {
    if (localUri !== url) {
      if (resolved.size >= 500) resolved.delete(resolved.keys().next().value!);
      resolved.set(url, localUri);
    } else resolved.delete(url);
    return localUri;
  }).finally(() => pending.delete(url));
  pending.set(url, result);
  return result;
}

export function peekCachedPoster(url: string): string | undefined {
  return resolved.get(url);
}
