let database: Promise<IDBDatabase> | undefined;

function openDraftStore() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('ballqish-admin-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('new-products');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = undefined; reject(request.error); };
  });
}

async function draftTransaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await openDraftStore();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction('new-products', mode);
    const request = action(transaction.objectStore('new-products'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

export function readProductDraft<T>(userId: string): Promise<T | undefined> {
  return draftTransaction('readonly', store => store.get(userId));
}

export function writeProductDraft<T>(userId: string, draft: T) {
  return draftTransaction('readwrite', store => store.put(draft, userId));
}

export function removeProductDraft(userId: string) {
  return draftTransaction('readwrite', store => store.delete(userId));
}
