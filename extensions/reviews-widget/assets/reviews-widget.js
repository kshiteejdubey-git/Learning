(function () {
  const root = document.getElementById("tp-reviews-root");
  if (!root) return;

  const shop = root.dataset.shop || "";
  const productId = root.dataset.productId || "";
  const productTitle = root.dataset.productTitle || "";
  const productHandle = root.dataset.productHandle || "";
  const apiEndpoint = root.dataset.apiEndpoint || "/apps/reviews";

  const state = {
    isOpen: true,
    stats: {
      totalCount: 0,
      averageRating: 0,
      recommendCount: 0,
      recommendPercentage: 0,
      breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
    },
    reviews: [],
    totalFiltered: 0,
    mediaGallery: [],
    ratingFilter: "",
    sortBy: "recent",
    mediaTab: "all",
    formRating: 5,
    formName: "",
    formEmail: "",
    formRecommends: true,
    formBody: "",
    selectedFiles: [],
    lightboxIndex: null,
    showWriteModal: false,
    loadingMore: false,
    submitting: false,
    uploadProgress: 0,
    submitError: "",
  };

  function compressImageIfNeeded(file) {
    if (!file.type.startsWith("image/") || file.size <= 800 * 1024) {
      return Promise.resolve(file);
    }
    return new Promise((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const maxDim = 1400;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) return resolve(file);
            resolve(
              new File([blob], file.name.replace(/\.\w+$/, ".jpg"), {
                type: "image/jpeg",
              }),
            );
          },
          "image/jpeg",
          0.82,
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      img.src = url;
    });
  }

  function postFormDataWithProgress(url, formData, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", url);
      xhr.timeout = 45000;
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && typeof onProgress === "function") {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
      xhr.onload = () => {
        let data = {};
        try {
          data = JSON.parse(xhr.responseText || "{}");
        } catch {
          data = {};
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else if (xhr.status === 413) {
          reject(new Error("Video/image is too large for store upload. Please keep videos under 20MB."));
        } else {
          reject(new Error(data.error || `Upload failed (${xhr.status})`));
        }
      };
      xhr.onerror = () => reject(new Error("Network error while uploading."));
      xhr.ontimeout = () =>
        reject(new Error("Upload timed out. Try a shorter/smaller video (under 20MB)."));
      xhr.send(formData);
    });
  }

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function resolveMediaUrl(url) {
    if (!url) return "";
    if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("blob:")) {
      return url;
    }
    return `${apiEndpoint}?media=${encodeURIComponent(url)}`;
  }

  function relTime(dateStr) {
    const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
    if (seconds < 60) return "just now";
    const mins = Math.floor(seconds / 60);
    if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;
    const years = Math.floor(months / 12);
    return `${years} year${years === 1 ? "" : "s"} ago`;
  }

  function starsHtml(rating) {
    const r = Math.round(rating || 0);
    let html = '<span class="tp-stars">';
    for (let i = 1; i <= 5; i++) {
      html += `<span class="${i <= r ? "" : "tp-star-empty"}">★</span>`;
    }
    html += "</span>";
    return html;
  }

  async function loadReviews(offset, append) {
    if (append) {
      state.loadingMore = true;
      render();
    }
    try {
      const params = new URLSearchParams({
        shop,
        productId,
        sort: state.sortBy,
        offset: String(offset || 0),
        limit: "5",
      });
      if (state.ratingFilter) params.set("rating", state.ratingFilter);

      const res = await fetch(`${apiEndpoint}?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      state.stats = data.stats;
      state.totalFiltered = data.totalFiltered;
      state.mediaGallery = data.mediaGallery || [];
      state.reviews = append
        ? state.reviews.concat(data.reviews || [])
        : data.reviews || [];
    } finally {
      state.loadingMore = false;
      render();
    }
  }

  function filteredMedia() {
    if (state.mediaTab === "images") {
      return state.mediaGallery.filter((m) => m.type === "image");
    }
    if (state.mediaTab === "videos") {
      return state.mediaGallery.filter((m) => m.type === "video");
    }
    return state.mediaGallery;
  }

  function render() {
    const mediaList = filteredMedia();
    const barsHtml = [5, 4, 3, 2, 1]
      .map((star) => {
        const count = (state.stats.breakdown && state.stats.breakdown[star]) || 0;
        const pct = state.stats.totalCount > 0 ? (count / state.stats.totalCount) * 100 : 0;
        const active = String(state.ratingFilter) === String(star) ? "is-active" : "";
        return `
          <button type="button" class="tp-bar-row ${active}" data-star-filter="${star}">
            <span class="tp-bar-label">${star} ${star === 1 ? "star" : "stars"}</span>
            <div class="tp-bar-track"><span class="tp-bar-fill" style="width:${pct}%"></span></div>
            <span class="tp-bar-count">${count}</span>
          </button>
        `;
      })
      .join("");

    const mediaSectionHtml =
      state.mediaGallery.length > 0
        ? `
      <div class="tp-media-section">
        <h3 class="tp-media-heading">Customer Images and Videos</h3>
        <div class="tp-media-tabs">
          <button type="button" class="tp-media-tab ${state.mediaTab === "all" ? "is-active" : ""}" data-media-tab="all">All</button>
          <button type="button" class="tp-media-tab ${state.mediaTab === "images" ? "is-active" : ""}" data-media-tab="images">Images</button>
          <button type="button" class="tp-media-tab ${state.mediaTab === "videos" ? "is-active" : ""}" data-media-tab="videos">Videos</button>
        </div>
        <div class="tp-media-grid">
          ${mediaList
            .map((m, idx) => {
              const src = resolveMediaUrl(m.url);
              return `
                <button type="button" class="tp-media-tile" data-lightbox="${idx}">
                  ${
                    m.type === "video" && !m.url.endsWith(".svg")
                      ? `<video src="${esc(src)}" muted playsinline></video>`
                      : `<img src="${esc(src)}" alt="${esc(m.fileName || "Customer media")}" />`
                  }
                  ${
                    m.type === "video"
                      ? `<span class="tp-video-badge"><span class="tp-video-play-circle">▶</span></span>`
                      : ""
                  }
                </button>
              `;
            })
            .join("")}
        </div>
      </div>
    `
        : "";

    const reviewsHtml = state.reviews
      .map(
        (r) => `
      <article class="tp-review-row">
        <div>
          <div class="tp-reviewer-name">${esc(r.authorName)}</div>
          ${r.verified ? '<div class="tp-reviewer-badge">Verified Buyer</div>' : ""}
        </div>
        <div class="tp-review-content">
          ${starsHtml(r.rating)}
          <div class="tp-review-date">${relTime(r.createdAt)}</div>
          <p class="tp-review-text">${esc(r.body)}</p>
          ${
            r.media && r.media.length > 0
              ? `<div class="tp-review-thumbs">
              ${r.media
                .map((m) => {
                  const src = resolveMediaUrl(m.url);
                  return `
                    <button type="button" class="tp-review-thumb-btn" data-media-id="${esc(m.id)}">
                      ${
                        m.type === "video" && !m.url.endsWith(".svg")
                          ? `<video src="${esc(src)}" muted playsinline></video>`
                          : `<img src="${esc(src)}" alt="${esc(m.fileName || "Media")}" />`
                      }
                      ${
                        m.type === "video"
                          ? `<span class="tp-video-badge"><span class="tp-video-play-circle" style="width:24px;height:24px;font-size:10px;">▶</span></span>`
                          : ""
                      }
                    </button>
                  `;
                })
                .join("")}
            </div>`
              : ""
          }
        </div>
      </article>
    `,
      )
      .join("");

    const avg = Number(state.stats.averageRating || 0).toFixed(1);

    root.innerHTML = `
      <div class="tp-body">
          <div class="tp-summary">
            <div class="tp-bars">${barsHtml}</div>
            <div class="tp-overall">
              <div class="tp-overall-title">Overall Rating</div>
              <div class="tp-overall-score-row">
                <span class="tp-overall-big">${avg}</span>
                <div>
                  <div class="tp-overall-stars">${starsHtml(state.stats.averageRating)}<span>${avg}</span></div>
                  <div class="tp-overall-meta">${state.stats.totalCount} Reviews</div>
                </div>
              </div>
              <div class="tp-overall-recommend">${state.stats.recommendCount} out of ${state.stats.totalCount} (${state.stats.recommendPercentage}%) reviewers recommend this product</div>
              <button type="button" class="tp-write-btn" id="tp-open-write">Write a Review</button>
            </div>
          </div>
          ${mediaSectionHtml}
          <div class="tp-toolbar">
            <div class="tp-count-label">${state.totalFiltered === 0 ? "0 Reviews" : `1 - ${state.reviews.length} of ${state.totalFiltered} Reviews`}</div>
            <div class="tp-controls">
              <span class="tp-filter-text">Filter Reviews</span>
              <select class="tp-select" id="tp-rating-select">
                <option value="" ${state.ratingFilter === "" ? "selected" : ""}>Rating:</option>
                <option value="5" ${state.ratingFilter === "5" ? "selected" : ""}>5 Stars</option>
                <option value="4" ${state.ratingFilter === "4" ? "selected" : ""}>4 Stars</option>
                <option value="3" ${state.ratingFilter === "3" ? "selected" : ""}>3 Stars</option>
                <option value="2" ${state.ratingFilter === "2" ? "selected" : ""}>2 Stars</option>
                <option value="1" ${state.ratingFilter === "1" ? "selected" : ""}>1 Star</option>
              </select>
              <select class="tp-select" id="tp-sort-select">
                <option value="recent" ${state.sortBy === "recent" ? "selected" : ""}>Sort By: Most Recent</option>
                <option value="highest" ${state.sortBy === "highest" ? "selected" : ""}>Sort By: Highest Rating</option>
                <option value="lowest" ${state.sortBy === "lowest" ? "selected" : ""}>Sort By: Lowest Rating</option>
                <option value="media" ${state.sortBy === "media" ? "selected" : ""}>Sort By: Photos & Videos</option>
              </select>
            </div>
          </div>
          <div class="tp-review-list">${reviewsHtml}</div>
          ${
            state.reviews.length < state.totalFiltered
              ? `<div class="tp-load-more-wrap"><button type="button" class="tp-load-more-btn" id="tp-load-more" ${state.loadingMore ? "disabled" : ""}>${state.loadingMore ? '<span class="tp-spinner"></span> Loading...' : "Load more"}</button></div>`
              : ""
          }
      </div>
      ${renderModals(mediaList)}
    `;

    bindEvents(mediaList);
  }

  function renderModals(mediaList) {
    let html = "";
    if (state.showWriteModal) {
      const starPicker = [1, 2, 3, 4, 5]
        .map(
          (star) => `
          <button
            type="button"
            class="tp-star-pick-btn ${star <= state.formRating ? "is-selected" : ""}"
            data-pick-star="${star}"
            aria-label="Rate ${star} stars"
          >★</button>
        `,
        )
        .join("");

      const previews = state.selectedFiles
        .map(
          (item, idx) => `
          <div class="tp-upload-preview-item">
            ${
              item.type === "video"
                ? `<video src="${esc(item.previewUrl)}" muted></video>`
                : `<img src="${esc(item.previewUrl)}" alt="Preview" />`
            }
            <button type="button" class="tp-upload-remove" data-remove-file="${idx}">×</button>
          </div>
        `,
        )
        .join("");

      html += `
        <div class="tp-modal-backdrop" id="tp-write-backdrop">
          <div class="tp-modal">
            <button type="button" class="tp-modal-close" id="tp-close-write">×</button>
            <h3 style="margin:0 0 16px;font-size:18px;">Write a Review</h3>
            <form id="tp-review-form">
              <div class="tp-form-group">
                <label class="tp-form-label">Overall Rating</label>
                <div class="tp-star-picker">${starPicker}</div>
              </div>
              <div class="tp-form-group">
                <label class="tp-form-label">Your Name *</label>
                <input type="text" name="authorName" id="tp-input-name" class="tp-input" required placeholder="e.g. Alex G." value="${esc(state.formName)}" />
              </div>
              <div class="tp-form-group">
                <label class="tp-form-label">Email (optional)</label>
                <input type="email" name="authorEmail" id="tp-input-email" class="tp-input" placeholder="you@example.com" value="${esc(state.formEmail)}" />
              </div>
              <div class="tp-form-group">
                <label class="tp-form-label">Do you recommend this product?</label>
                <div style="display:flex;gap:16px;font-size:13px;">
                  <label style="display:flex;gap:6px;align-items:center;">
                    <input type="radio" name="recommends" value="true" ${state.formRecommends ? "checked" : ""} /> Yes
                  </label>
                  <label style="display:flex;gap:6px;align-items:center;">
                    <input type="radio" name="recommends" value="false" ${!state.formRecommends ? "checked" : ""} /> No
                  </label>
                </div>
              </div>
              <div class="tp-form-group">
                <label class="tp-form-label">Your Review *</label>
                <textarea name="body" id="tp-input-body" class="tp-textarea" required placeholder="Share your thoughts on scent, longevity, packaging...">${esc(state.formBody)}</textarea>
              </div>
              <div class="tp-form-group">
                <label class="tp-form-label">Add Photos or Videos (up to 6)</label>
                <div class="tp-upload-zone" id="tp-upload-trigger">
                  Click to upload photos or videos (JPG, PNG, MP4, WebM)
                  <input type="file" id="tp-media-input" accept="image/*,video/*" multiple style="display:none;" />
                </div>
                ${previews ? `<div class="tp-upload-previews">${previews}</div>` : ""}
              </div>
              ${state.submitError ? `<p style="color:#b91c1c;font-size:13px;margin:0 0 12px;">${esc(state.submitError)}</p>` : ""}
              <button type="submit" id="tp-submit-btn" class="tp-submit-btn" ${state.submitting ? "disabled" : ""}>
                ${state.submitting ? (state.uploadProgress > 0 ? `Uploading ${state.uploadProgress}%...` : "Submitting...") : "Submit Review"}
              </button>
            </form>
          </div>
        </div>
      `;
    }

    if (state.lightboxIndex !== null && mediaList[state.lightboxIndex]) {
      const item = mediaList[state.lightboxIndex];
      const src = resolveMediaUrl(item.url);
      html += `
        <div class="tp-modal-backdrop" id="tp-lb-backdrop">
          <div class="tp-lightbox">
            <button type="button" class="tp-modal-close" id="tp-close-lb">×</button>
            <div class="tp-lightbox-media">
              ${
                item.type === "video" && !item.url.endsWith(".svg")
                  ? `<video src="${esc(src)}" controls autoplay playsinline></video>`
                  : `<img src="${esc(src)}" alt="${esc(item.fileName || "Media")}" />`
              }
            </div>
            <div class="tp-lightbox-info">
              <div style="font-weight:600;font-size:15px;">${esc(item.review?.authorName || "Customer")}</div>
              ${starsHtml(item.review?.rating || 5)}
              <div class="tp-review-date">${item.review?.createdAt ? relTime(item.review.createdAt) : ""}</div>
              <p class="tp-review-text">${esc(item.review?.body || "")}</p>
              <div style="margin-top:auto;display:flex;gap:8px;">
                <button type="button" class="tp-load-more-btn" id="tp-lb-prev" style="padding:6px 14px;" ${state.lightboxIndex <= 0 ? "disabled" : ""}>← Prev</button>
                <button type="button" class="tp-load-more-btn" id="tp-lb-next" style="padding:6px 14px;" ${state.lightboxIndex >= mediaList.length - 1 ? "disabled" : ""}>Next →</button>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    return html;
  }

  function bindEvents(mediaList) {
    const accBtn = document.getElementById("tp-acc-toggle");
    if (accBtn) {
      accBtn.onclick = () => {
        state.isOpen = !state.isOpen;
        render();
      };
    }

    root.querySelectorAll("[data-star-filter]").forEach((btn) => {
      btn.onclick = () => {
        const star = btn.getAttribute("data-star-filter");
        state.ratingFilter = state.ratingFilter === star ? "" : star;
        loadReviews(0, false);
      };
    });

    root.querySelectorAll("[data-media-tab]").forEach((btn) => {
      btn.onclick = () => {
        state.mediaTab = btn.getAttribute("data-media-tab");
        render();
      };
    });

    root.querySelectorAll("[data-lightbox]").forEach((btn) => {
      btn.onclick = () => {
        state.lightboxIndex = Number(btn.getAttribute("data-lightbox"));
        render();
      };
    });

    root.querySelectorAll("[data-media-id]").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute("data-media-id");
        const idx = mediaList.findIndex((m) => m.id === id);
        if (idx >= 0) {
          state.lightboxIndex = idx;
          render();
        }
      };
    });

    const ratingSelect = document.getElementById("tp-rating-select");
    if (ratingSelect) {
      ratingSelect.onchange = (e) => {
        state.ratingFilter = e.target.value;
        loadReviews(0, false);
      };
    }

    const sortSelect = document.getElementById("tp-sort-select");
    if (sortSelect) {
      sortSelect.onchange = (e) => {
        state.sortBy = e.target.value;
        loadReviews(0, false);
      };
    }

    const loadMoreBtn = document.getElementById("tp-load-more");
    if (loadMoreBtn) {
      loadMoreBtn.onclick = () => loadReviews(state.reviews.length, true);
    }

    const openWriteBtn = document.getElementById("tp-open-write");
    if (openWriteBtn) {
      openWriteBtn.onclick = () => {
        state.showWriteModal = true;
        render();
      };
    }

    const closeWrite = document.getElementById("tp-close-write");
    if (closeWrite) {
      closeWrite.onclick = () => {
        state.showWriteModal = false;
        render();
      };
    }

    root.querySelectorAll("[data-pick-star]").forEach((btn) => {
      btn.onclick = () => {
        state.formRating = Number(btn.getAttribute("data-pick-star"));
        render();
      };
    });

    const inputName = document.getElementById("tp-input-name");
    if (inputName) {
      inputName.oninput = (e) => {
        state.formName = e.target.value;
      };
    }

    const inputEmail = document.getElementById("tp-input-email");
    if (inputEmail) {
      inputEmail.oninput = (e) => {
        state.formEmail = e.target.value;
      };
    }

    const inputBody = document.getElementById("tp-input-body");
    if (inputBody) {
      inputBody.oninput = (e) => {
        state.formBody = e.target.value;
      };
    }

    root.querySelectorAll('input[name="recommends"]').forEach((radio) => {
      radio.onchange = (e) => {
        state.formRecommends = e.target.value === "true";
      };
    });

    const uploadTrigger = document.getElementById("tp-upload-trigger");
    const mediaInput = document.getElementById("tp-media-input");
    if (uploadTrigger && mediaInput) {
      uploadTrigger.onclick = () => mediaInput.click();
      mediaInput.onchange = (e) => {
        const files = Array.from(e.target.files || []);
        const mapped = files.map((file) => ({
          file,
          type: file.type.startsWith("video/") ? "video" : "image",
          previewUrl: URL.createObjectURL(file),
        }));
        state.selectedFiles = state.selectedFiles.concat(mapped).slice(0, 6);
        render();
      };
    }

    root.querySelectorAll("[data-remove-file]").forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.getAttribute("data-remove-file"));
        const target = state.selectedFiles[idx];
        if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
        state.selectedFiles = state.selectedFiles.filter((_, i) => i !== idx);
        render();
      };
    });

    const closeLb = document.getElementById("tp-close-lb");
    if (closeLb) {
      closeLb.onclick = () => {
        state.lightboxIndex = null;
        render();
      };
    }

    const prevLb = document.getElementById("tp-lb-prev");
    if (prevLb) {
      prevLb.onclick = () => {
        state.lightboxIndex = Math.max(0, state.lightboxIndex - 1);
        render();
      };
    }

    const nextLb = document.getElementById("tp-lb-next");
    if (nextLb) {
      nextLb.onclick = () => {
        state.lightboxIndex = Math.min(mediaList.length - 1, state.lightboxIndex + 1);
        render();
      };
    }

    const form = document.getElementById("tp-review-form");
    if (form) {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const totalSize = state.selectedFiles.reduce((s, item) => s + (item.file?.size || 0), 0);
        if (totalSize > 25 * 1024 * 1024) {
          state.submitError = "Total upload size exceeds 25MB. Please use a shorter video.";
          render();
          return;
        }

        state.submitting = true;
        state.uploadProgress = 0;
        state.submitError = "";
        render();

        try {
          const fd = new FormData(form);
          fd.set("shop", shop);
          fd.set("productId", productId);
          fd.set("productTitle", productTitle);
          fd.set("productHandle", productHandle);
          fd.set("rating", String(state.formRating));

          const preparedFiles = await Promise.all(
            state.selectedFiles.map((item) => compressImageIfNeeded(item.file)),
          );
          preparedFiles.forEach((file) => fd.append("media", file));

          const data = await postFormDataWithProgress(apiEndpoint, fd, (pct) => {
            state.uploadProgress = pct;
            const btn = document.getElementById("tp-submit-btn");
            if (btn) {
              btn.textContent = pct < 100 ? `Uploading ${pct}%...` : "Processing...";
            }
          });

          state.stats = data.stats;
          state.reviews = data.reviews || [];
          state.totalFiltered = data.totalFiltered || 0;
          state.mediaGallery = data.mediaGallery || [];
          state.selectedFiles.forEach((f) => URL.revokeObjectURL(f.previewUrl));
          state.selectedFiles = [];
          state.formRating = 5;
          state.formName = "";
          state.formEmail = "";
          state.formRecommends = true;
          state.formBody = "";
          state.showWriteModal = false;
        } catch (err) {
          state.submitError = err instanceof Error ? err.message : "Failed to submit";
        } finally {
          state.submitting = false;
          state.uploadProgress = 0;
          render();
        }
      };
    }
  }

  loadReviews(0, false);
})();
