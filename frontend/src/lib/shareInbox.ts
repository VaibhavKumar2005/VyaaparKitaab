export interface SharedInboxPayload {
  title: string;
  text: string;
  url: string;
  file: File | null;
}

const SHARE_CACHE_NAME = 'vk-share-target-v1';

interface CachedShareMeta {
  title?: string;
  text?: string;
  url?: string;
  hasFile?: boolean;
  fileName?: string;
  fileType?: string;
}

export function buildCombinedSharedText(payload: Pick<SharedInboxPayload, 'title' | 'text' | 'url'>): string {
  return [payload.title, payload.text, payload.url]
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n');
}

export async function consumeSharedInbox(search: string): Promise<SharedInboxPayload | null> {
  const params = new URLSearchParams(search);
  const queryTitle = params.get('title') ?? '';
  const queryText = params.get('text') ?? '';
  const queryUrl = params.get('url') ?? '';

  if (queryTitle.trim() || queryText.trim() || queryUrl.trim()) {
    return {
      title: queryTitle,
      text: queryText,
      url: queryUrl,
      file: null,
    };
  }

  if (typeof caches === 'undefined') {
    return null;
  }

  try {
    const cache = await caches.open(SHARE_CACHE_NAME);
    const metaResp = await cache.match('/__vk_shared_meta');
    if (!metaResp) {
      return null;
    }

    const meta = (await metaResp.json()) as CachedShareMeta;
    let sharedFile: File | null = null;
    if (meta.hasFile) {
      const fileResp = await cache.match('/__vk_shared_file');
      if (fileResp) {
        const blob = await fileResp.blob();
        if (blob.size > 0) {
          sharedFile = new File([blob], meta.fileName || 'shared-receipt.jpg', {
            type: meta.fileType || blob.type || 'image/jpeg',
          });
        }
      }
    }

    await Promise.all([cache.delete('/__vk_shared_meta'), cache.delete('/__vk_shared_file')]);

    if (!meta.title && !meta.text && !meta.url && !sharedFile) {
      return null;
    }

    return {
      title: meta.title ?? '',
      text: meta.text ?? '',
      url: meta.url ?? '',
      file: sharedFile,
    };
  } catch {
    return null;
  }
}
