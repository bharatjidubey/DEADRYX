// memories.js - Handling IndexedDB for media storage

const DB_NAME = "FitnessMemoriesDB";
const DB_VERSION = 1;
const STORE_NAME = "mediaStore";

// Size limits
const MAX_IMAGE_SIZE_MB = 8;
const MAX_VIDEO_SIZE_MB = 25;
const MAX_IMAGE_SIZE = MAX_IMAGE_SIZE_MB * 1024 * 1024;
const MAX_VIDEO_SIZE = MAX_VIDEO_SIZE_MB * 1024 * 1024;

let db;

const initDB = () => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = (event) => {
      console.error("Database error: " + event.target.errorCode);
      reject(event.target.errorCode);
    };

    request.onsuccess = (event) => {
      db = event.target.result;
      resolve(db);
    };

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const objectStore = db.createObjectStore(STORE_NAME, { keyPath: "id", autoIncrement: true });
        objectStore.createIndex("timestamp", "timestamp", { unique: false });
      }
    };
  });
};

/**
 * Save media to IndexedDB.
 * Accepts either a raw File object or a pre-built media object (from Drive download).
 * Pre-built objects must have: { file, type, timestamp, dateStr }
 */
const saveMedia = async (fileOrObj) => {
  if (!db) await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], "readwrite");
    const store = transaction.objectStore(STORE_NAME);

    let mediaObj;

    // If it's a pre-built object (from Drive sync), use it directly
    if (fileOrObj.timestamp && fileOrObj.dateStr && fileOrObj.type) {
      mediaObj = {
        file: fileOrObj.file,
        type: fileOrObj.type,
        timestamp: fileOrObj.timestamp,
        dateStr: fileOrObj.dateStr
      };
    } else {
      // It's a raw File object from user upload
      mediaObj = {
        file: fileOrObj,
        type: fileOrObj.type.startsWith('video') ? 'video' : 'image',
        timestamp: new Date().getTime(),
        dateStr: new Date().toLocaleString(undefined, {
          month: 'short', day: 'numeric', year: 'numeric',
          hour: '2-digit', minute: '2-digit'
        })
      };
    }

    const request = store.add(mediaObj);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

const getAllMedia = async () => {
  if (!db) await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();

    request.onsuccess = () => {
      const results = request.result.sort((a, b) => b.timestamp - a.timestamp);
      resolve(results);
    };
    request.onerror = () => reject(request.error);
  });
};

const deleteMedia = async (id) => {
  if (!db) await initDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.delete(id);
    request.onsuccess = () => resolve(true);
    request.onerror = () => reject(request.error);
  });
};

// Track active Object URLs to prevent browser memory leaks
let activeObjectUrls = [];
window.addEventListener('pagehide', () => {
  activeObjectUrls.forEach(url => URL.revokeObjectURL(url));
  activeObjectUrls = [];
});

// ==========================================
// Upload Toast Notification System
// ==========================================

let toastTimeout = null;

const getOrCreateToast = () => {
  let toast = document.getElementById('uploadToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'uploadToast';
    toast.className = 'upload-toast';
    toast.innerHTML = `
      <div class="upload-toast-body">
        <div class="upload-toast-icon"></div>
        <div class="upload-toast-info">
          <p class="upload-toast-title"></p>
          <p class="upload-toast-subtitle"></p>
        </div>
      </div>
      <div class="upload-toast-progress">
        <div class="upload-toast-progress-bar"></div>
      </div>
    `;
    document.body.appendChild(toast);
  }
  return toast;
};

const showUploadToast = (state, title, subtitle, progressPercent) => {
  const toast = getOrCreateToast();
  const iconEl = toast.querySelector('.upload-toast-icon');
  const titleEl = toast.querySelector('.upload-toast-title');
  const subtitleEl = toast.querySelector('.upload-toast-subtitle');
  const progressBar = toast.querySelector('.upload-toast-progress-bar');

  // Clear previous timeout
  if (toastTimeout) {
    clearTimeout(toastTimeout);
    toastTimeout = null;
  }

  // Remove old state classes
  toast.classList.remove('uploading', 'success', 'error');
  toast.classList.add(state);

  // Set icon based on state
  if (state === 'uploading') {
    iconEl.innerHTML = '<div class="upload-spinner"></div>';
  } else if (state === 'success') {
    iconEl.innerHTML = `<div class="upload-checkmark"><svg viewBox="0 0 24 24"><path d="M5 13l4 4L19 7"/></svg></div>`;
  } else if (state === 'error') {
    iconEl.innerHTML = '<span class="upload-error-icon">✕</span>';
  }

  titleEl.textContent = title;
  subtitleEl.textContent = subtitle;

  if (typeof progressPercent === 'number') {
    progressBar.style.width = progressPercent + '%';
  }

  // Show toast
  toast.classList.add('show');

  // Auto-hide after success/error
  if (state === 'success' || state === 'error') {
    toastTimeout = setTimeout(() => {
      toast.classList.remove('show');
    }, 3500);
  }
};

const hideUploadToast = () => {
  const toast = document.getElementById('uploadToast');
  if (toast) {
    toast.classList.remove('show');
  }
};

// ==========================================
// Lightbox System
// ==========================================

const getOrCreateLightbox = () => {
  let lb = document.getElementById('mediaLightbox');
  if (!lb) {
    lb = document.createElement('div');
    lb.id = 'mediaLightbox';
    lb.className = 'media-lightbox';
    lb.innerHTML = `
      <button class="lightbox-close" aria-label="Close lightbox">✕</button>
      <div class="lightbox-date"></div>
    `;
    document.body.appendChild(lb);

    // Close on click background or close button
    lb.addEventListener('click', (e) => {
      if (e.target === lb || e.target.classList.contains('lightbox-close')) {
        closeLightbox();
      }
    });
  }
  return lb;
};

const openLightbox = (src, type, dateStr) => {
  const lb = getOrCreateLightbox();
  const dateEl = lb.querySelector('.lightbox-date');

  // Remove any old media
  const oldMedia = lb.querySelector('img, video');
  if (oldMedia) oldMedia.remove();

  let mediaEl;
  if (type === 'video') {
    mediaEl = document.createElement('video');
    mediaEl.src = src;
    mediaEl.controls = true;
    mediaEl.autoplay = true;
  } else {
    mediaEl = document.createElement('img');
    mediaEl.src = src;
    mediaEl.alt = 'Workout Memory - Full Size';
  }

  // Insert before the date element
  lb.insertBefore(mediaEl, dateEl);
  dateEl.textContent = dateStr || '';

  // Activate
  requestAnimationFrame(() => {
    lb.classList.add('active');
  });

  // Lock body scroll
  document.body.style.overflow = 'hidden';
};

const closeLightbox = () => {
  const lb = document.getElementById('mediaLightbox');
  if (!lb) return;

  lb.classList.remove('active');
  document.body.style.overflow = '';

  // Pause video if playing
  const vid = lb.querySelector('video');
  if (vid) vid.pause();

  // Remove media after transition (only if lightbox wasn't reopened)
  setTimeout(() => {
    if (!lb.classList.contains('active')) {
      const media = lb.querySelector('img, video');
      if (media) media.remove();
    }
  }, 350);
};

// ==========================================
// Timeline Rendering
// ==========================================

const renderTimeline = async () => {
  const container = document.getElementById('mediaTimeline');
  if (!container) return;

  // Revoke previous object URLs to prevent browser memory leaks
  activeObjectUrls.forEach(url => URL.revokeObjectURL(url));
  activeObjectUrls = [];

  container.innerHTML = '';

  try {
    const items = await getAllMedia();

    if (items.length === 0) {
      container.innerHTML = `<p class="muted-text">No memories uploaded yet.</p>`;
      return;
    }

    const fragment = document.createDocumentFragment();
    items.forEach((item, index) => {
      const card = document.createElement('div');
      card.className = 'media-card';
      card.style.animationDelay = `${index * 0.06}s`;

      const fileUrl = URL.createObjectURL(item.file);
      activeObjectUrls.push(fileUrl);

      const safeDateStr = (typeof window.escapeHtml === 'function')
        ? window.escapeHtml(item.dateStr || '')
        : String(item.dateStr || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      const safeId = Number.isFinite(Number(item.id)) ? Number(item.id) : 0;

      const mediaNode = item.type === 'video'
        ? `<video src="${fileUrl}" controls preload="metadata"></video>`
        : `<img src="${fileUrl}" alt="Workout Memory" loading="lazy">`;

      card.innerHTML = `
        ${mediaNode}
        <button type="button" class="media-delete-btn" title="Delete memory" data-id="${safeId}" aria-label="Delete memory">&times;</button>
        <div class="media-timestamp">${safeDateStr}</div>
      `;

      // Open lightbox on click (for images, click anywhere; for videos, only on timestamp)
      if (item.type === 'video') {
        const timestamp = card.querySelector('.media-timestamp');
        timestamp.style.cursor = 'pointer';
        timestamp.addEventListener('click', () => openLightbox(fileUrl, 'video', item.dateStr));
      } else {
        card.addEventListener('click', (e) => {
          if (e.target.closest('.media-delete-btn')) return;
          openLightbox(fileUrl, 'image', item.dateStr);
        });
      }

      // Delete button listener
      const deleteBtn = card.querySelector('.media-delete-btn');
      if (deleteBtn) {
        deleteBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (confirm("Are you sure you want to delete this memory?")) {
            try {
              await deleteMedia(item.id);
              await renderTimeline();
              showUploadToast('success', 'Memory Deleted', 'The item was removed from storage.', 100);
            } catch (err) {
              console.error("Failed to delete media", err);
              showUploadToast('error', 'Delete Failed', 'Could not delete item from storage.');
            }
          }
        });
      }

      fragment.appendChild(card);
    });
    container.appendChild(fragment);
  } catch (error) {
    console.error("Failed to load media", error);
  }
};

// Expose DB functions globally so gdrive-sync.js can access them
window.MemoriesDB = {
  initDB,
  saveMedia,
  deleteMedia,
  getAllMedia,
  renderTimeline
};

/**
 * Inspect leading file header bytes (magic signature) so renamed executables or
 * spoofed MIME types cannot pass validation as PNG, JPEG, or MP4 media.
 */
async function verifyMediaMagicBytes(file) {
  try {
    const slice = file.slice(0, 12);
    const buf = await slice.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length < 3) return false;

    if (file.type === 'image/png') {
      const pngSig = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
      return bytes.length >= 8 && pngSig.every((b, i) => bytes[i] === b);
    }
    if (file.type === 'image/jpeg') {
      return bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF;
    }
    if (file.type === 'video/mp4') {
      // ISO Base Media File Format: 'ftyp' box marker at offset 4..7
      return bytes.length >= 8 &&
        bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
    }
  } catch {
    return false;
  }
  return false;
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    await initDB();
    await renderTimeline();
  } catch (err) {
    console.error("Failed to init DB", err);
  }

  const uploadInput = document.getElementById('mediaUpload');
  if (uploadInput) {
    uploadInput.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;

      if (file.size <= 0) {
        showUploadToast('error', 'Empty File', 'The selected file is 0 bytes and cannot be uploaded.');
        uploadInput.value = '';
        return;
      }

      const validTypes = ['image/png', 'image/jpeg', 'video/mp4'];
      if (!validTypes.includes(file.type)) {
        showUploadToast('error', 'Invalid File Type', 'Please upload PNG, JPEG, or MP4.');
        uploadInput.value = '';
        return;
      }

      // File size validation
      const isVideo = file.type.startsWith('video');
      const maxSize = isVideo ? MAX_VIDEO_SIZE : MAX_IMAGE_SIZE;
      const maxSizeMB = isVideo ? MAX_VIDEO_SIZE_MB : MAX_IMAGE_SIZE_MB;

      if (file.size > maxSize) {
        const fileSizeMB = (file.size / (1024 * 1024)).toFixed(1);
        showUploadToast('error', 'File Too Large', `Max ${maxSizeMB} MB allowed. Yours: ${fileSizeMB} MB`);
        uploadInput.value = '';
        return;
      }

      const hasValidSignature = await verifyMediaMagicBytes(file);
      if (!hasValidSignature) {
        showUploadToast('error', 'Invalid File Content', 'File signature does not match a valid PNG, JPEG, or MP4.');
        uploadInput.value = '';
        return;
      }

      const fileSizeStr = (file.size / (1024 * 1024)).toFixed(1) + ' MB';
      const fileNameStr = file.name.length > 25 ? file.name.substring(0, 22) + '...' : file.name;

      // Show uploading state
      showUploadToast('uploading', `Saving "${fileNameStr}"`, `${fileSizeStr} · Processing...`, 30);

      const btn = document.querySelector('button[onclick*="mediaUpload"]');
      const originalText = btn ? btn.innerText : '';
      if (btn) {
        btn.innerText = "Saving...";
        btn.disabled = true;
      }

      try {
        // Simulate progress stages
        showUploadToast('uploading', `Saving "${fileNameStr}"`, `${fileSizeStr} · Writing to storage...`, 60);

        await saveMedia(file);

        showUploadToast('uploading', `Saving "${fileNameStr}"`, `${fileSizeStr} · Rendering timeline...`, 85);

        await renderTimeline();

        // Show success
        showUploadToast('success', 'Upload Successful!', `"${fileNameStr}" saved to memories`, 100);

        // Trigger Google Drive upload if connected
        if (typeof window.uploadMemoriesToDrive === 'function') {
          window.uploadMemoriesToDrive();
        }
      } catch (err) {
        console.error("Failed to save media", err);
        showUploadToast('error', 'Upload Failed', 'Storage error. The file may be too large.');
      } finally {
        if (btn) {
          btn.innerText = originalText;
          btn.disabled = false;
        }
      }

      uploadInput.value = '';
    });
  }
});