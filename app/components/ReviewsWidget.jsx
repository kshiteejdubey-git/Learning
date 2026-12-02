import { useEffect, useRef, useState } from "react";
import "./reviews-widget.css";

function formatRelativeTime(dateInput) {
  const date = new Date(dateInput);
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;
  const years = Math.floor(months / 12);
  return `${years} year${years === 1 ? "" : "s"} ago`;
}

function StarRating({ rating, size = 14 }) {
  const rounded = Math.round(rating);
  return (
    <span className="tp-stars" style={{ fontSize: `${size}px` }} aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <span key={star} className={star <= rounded ? "" : "tp-star-empty"}>
          ★
        </span>
      ))}
    </span>
  );
}

export default function ReviewsWidget({
  shop = "demo-store.myshopify.com",
  productId = "demo-versace-eros",
  productTitle = "Versace Eros Cologne Eau De Toilette For Men",
  apiEndpoint = "/api/reviews",
  initialData = null,
}) {
  const [isOpen, setIsOpen] = useState(true);
  const [stats, setStats] = useState(
    initialData?.stats || {
      totalCount: 0,
      averageRating: 0,
      recommendCount: 0,
      recommendPercentage: 0,
      breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
    },
  );
  const [reviews, setReviews] = useState(initialData?.reviews || []);
  const [totalFiltered, setTotalFiltered] = useState(
    initialData?.totalFiltered || 0,
  );
  const [mediaGallery, setMediaGallery] = useState(
    initialData?.mediaGallery || [],
  );

  const [ratingFilter, setRatingFilter] = useState("");
  const [sortBy, setSortBy] = useState("recent");
  const [mediaTab, setMediaTab] = useState("all");
  const [loading, setLoading] = useState(false);

  // Lightbox state
  const [lightboxIndex, setLightboxIndex] = useState(null);

  // Write Review Modal state
  const [showWriteModal, setShowWriteModal] = useState(false);
  const [formRating, setFormRating] = useState(5);
  const [formName, setFormName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formRecommends, setFormRecommends] = useState(true);
  const [formBody, setFormBody] = useState("");
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const fileInputRef = useRef(null);

  const fetchReviews = async ({
    nextRating = ratingFilter,
    nextSort = sortBy,
    offset = 0,
    append = false,
  } = {}) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        shop,
        productId,
        sort: nextSort,
        offset: String(offset),
        limit: "5",
      });
      if (nextRating) params.set("rating", String(nextRating));

      const res = await fetch(`${apiEndpoint}?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to load reviews");
      const data = await res.json();

      setStats(data.stats);
      setTotalFiltered(data.totalFiltered);
      setMediaGallery(data.mediaGallery || []);
      setReviews((prev) =>
        append ? [...prev, ...(data.reviews || [])] : data.reviews || [],
      );
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!initialData) {
      fetchReviews({ offset: 0, append: false });
    }
  }, [shop, productId]);

  const handleRatingChange = (val) => {
    const next = val === ratingFilter ? "" : val;
    setRatingFilter(next);
    fetchReviews({ nextRating: next, nextSort: sortBy, offset: 0, append: false });
  };

  const handleSortChange = (nextSort) => {
    setSortBy(nextSort);
    fetchReviews({ nextRating: ratingFilter, nextSort, offset: 0, append: false });
  };

  const handleLoadMore = () => {
    fetchReviews({
      nextRating: ratingFilter,
      nextSort: sortBy,
      offset: reviews.length,
      append: true,
    });
  };

  const filteredMedia = mediaGallery.filter((item) => {
    if (mediaTab === "images") return item.type === "image";
    if (mediaTab === "videos") return item.type === "video";
    return true;
  });

  const handleFileSelect = (e) => {
    const files = Array.from(e.target.files || []);
    const mapped = files.map((file) => ({
      file,
      type: file.type.startsWith("video/") ? "video" : "image",
      previewUrl: URL.createObjectURL(file),
    }));
    setSelectedFiles((prev) => [...prev, ...mapped].slice(0, 6));
  };

  const removeSelectedFile = (index) => {
    setSelectedFiles((prev) => {
      const target = prev[index];
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    setSubmitError("");
    if (!formName.trim() || !formBody.trim()) {
      setSubmitError("Please enter your name and review.");
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("shop", shop);
      fd.append("productId", productId);
      fd.append("productTitle", productTitle);
      fd.append("authorName", formName.trim());
      if (formEmail.trim()) fd.append("authorEmail", formEmail.trim());
      fd.append("rating", String(formRating));
      fd.append("recommends", String(formRecommends));
      fd.append("body", formBody.trim());
      selectedFiles.forEach((item) => {
        fd.append("media", item.file);
      });

      const res = await fetch(apiEndpoint, {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not submit review");
      }

      setStats(data.stats);
      setReviews(data.reviews || []);
      setTotalFiltered(data.totalFiltered || 0);
      setMediaGallery(data.mediaGallery || []);
      setRatingFilter("");
      setSortBy("recent");

      // Reset form
      selectedFiles.forEach((f) => URL.revokeObjectURL(f.previewUrl));
      setSelectedFiles([]);
      setFormName("");
      setFormEmail("");
      setFormBody("");
      setFormRating(5);
      setFormRecommends(true);
      setShowWriteModal(false);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to submit");
    } finally {
      setSubmitting(false);
    }
  };

  const activeLightboxItem =
    lightboxIndex !== null ? filteredMedia[lightboxIndex] : null;

  return (
    <section className="tp-widget" aria-label="Customer Reviews">
      <div className="tp-body">
          {/* Rating Summary */}
          <div className="tp-summary">
            <div className="tp-bars">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = stats.breakdown?.[star] || 0;
                const pct =
                  stats.totalCount > 0 ? (count / stats.totalCount) * 100 : 0;
                const isActive = String(ratingFilter) === String(star);
                return (
                  <button
                    key={star}
                    type="button"
                    className={`tp-bar-row ${isActive ? "is-active" : ""}`}
                    onClick={() => handleRatingChange(String(star))}
                    title={`Filter by ${star} star${star === 1 ? "" : "s"}`}
                  >
                    <span className="tp-bar-label">
                      {star} {star === 1 ? "star" : "stars"}
                    </span>
                    <div className="tp-bar-track">
                      <span
                        className="tp-bar-fill"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="tp-bar-count">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="tp-overall">
              <div className="tp-overall-title">Overall Rating</div>
              <div className="tp-overall-score-row">
                <span className="tp-overall-big">
                  {Number(stats.averageRating || 0).toFixed(1)}
                </span>
                <div>
                  <div className="tp-overall-stars">
                    <StarRating rating={stats.averageRating || 0} size={15} />
                    <span>{Number(stats.averageRating || 0).toFixed(1)}</span>
                  </div>
                  <div className="tp-overall-meta">
                    {stats.totalCount} Reviews
                  </div>
                </div>
              </div>
              <div className="tp-overall-recommend">
                {stats.recommendCount} out of {stats.totalCount} (
                {stats.recommendPercentage}%) reviewers recommend this product
              </div>
              <button
                type="button"
                className="tp-write-btn"
                onClick={() => setShowWriteModal(true)}
              >
                Write a Review
              </button>
            </div>
          </div>

          {/* Customer Images and Videos */}
          {mediaGallery.length > 0 && (
            <div className="tp-media-section">
              <h3 className="tp-media-heading">Customer Images and Videos</h3>
              <div className="tp-media-tabs">
                {[
                  { key: "all", label: "All" },
                  { key: "images", label: "Images" },
                  { key: "videos", label: "Videos" },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    className={`tp-media-tab ${mediaTab === tab.key ? "is-active" : ""}`}
                    onClick={() => setMediaTab(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="tp-media-grid">
                {filteredMedia.map((media, idx) => (
                  <button
                    key={media.id}
                    type="button"
                    className="tp-media-tile"
                    onClick={() => setLightboxIndex(idx)}
                    aria-label={`View customer ${media.type}`}
                  >
                    {media.type === "video" && !media.url.endsWith(".svg") ? (
                      <video src={media.url} muted playsInline />
                    ) : (
                      <img
                        src={media.url}
                        alt={media.fileName || "Customer review media"}
                      />
                    )}
                    {media.type === "video" && (
                      <span className="tp-video-badge">
                        <span className="tp-video-play-circle">▶</span>
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Filter & Sort Toolbar */}
          <div className="tp-toolbar">
            <div className="tp-count-label">
              {totalFiltered === 0
                ? "0 Reviews"
                : `1 - ${reviews.length} of ${totalFiltered} Reviews`}
            </div>
            <div className="tp-controls">
              <span className="tp-filter-text">Filter Reviews</span>
              <select
                className="tp-select"
                aria-label="Filter by rating"
                value={ratingFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setRatingFilter(val);
                  fetchReviews({
                    nextRating: val,
                    nextSort: sortBy,
                    offset: 0,
                    append: false,
                  });
                }}
              >
                <option value="">Rating:</option>
                <option value="5">5 Stars</option>
                <option value="4">4 Stars</option>
                <option value="3">3 Stars</option>
                <option value="2">2 Stars</option>
                <option value="1">1 Star</option>
              </select>

              <select
                className="tp-select"
                aria-label="Sort reviews"
                value={sortBy}
                onChange={(e) => handleSortChange(e.target.value)}
              >
                <option value="recent">Sort By: Most Recent</option>
                <option value="highest">Sort By: Highest Rating</option>
                <option value="lowest">Sort By: Lowest Rating</option>
                <option value="media">Sort By: Photos & Videos</option>
              </select>
            </div>
          </div>

          {/* Review List */}
          <div className="tp-review-list">
            {reviews.map((review) => (
              <article key={review.id} className="tp-review-row">
                <div>
                  <div className="tp-reviewer-name">{review.authorName}</div>
                  {review.verified && (
                    <div className="tp-reviewer-badge">Verified Buyer</div>
                  )}
                </div>
                <div className="tp-review-content">
                  <StarRating rating={review.rating} size={14} />
                  <div className="tp-review-date">
                    {formatRelativeTime(review.createdAt)}
                  </div>
                  <p className="tp-review-text">{review.body}</p>
                  {review.media && review.media.length > 0 && (
                    <div className="tp-review-thumbs">
                      {review.media.map((m) => {
                        const galleryIdx = filteredMedia.findIndex(
                          (g) => g.id === m.id,
                        );
                        return (
                          <button
                            key={m.id}
                            type="button"
                            className="tp-review-thumb-btn"
                            onClick={() => {
                              if (galleryIdx >= 0) {
                                setLightboxIndex(galleryIdx);
                              } else {
                                setMediaTab("all");
                                const allIdx = mediaGallery.findIndex(
                                  (g) => g.id === m.id,
                                );
                                if (allIdx >= 0) setLightboxIndex(allIdx);
                              }
                            }}
                          >
                            {m.type === "video" && !m.url.endsWith(".svg") ? (
                              <video src={m.url} muted playsInline />
                            ) : (
                              <img
                                src={m.url}
                                alt={m.fileName || "Customer photo"}
                              />
                            )}
                            {m.type === "video" && (
                              <span className="tp-video-badge">
                                <span
                                  className="tp-video-play-circle"
                                  style={{ width: 24, height: 24, fontSize: 10 }}
                                >
                                  ▶
                                </span>
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>

          {/* Load More */}
          {reviews.length < totalFiltered && (
            <div className="tp-load-more-wrap">
              <button
                type="button"
                className="tp-load-more-btn"
                onClick={handleLoadMore}
                disabled={loading}
              >
                {loading ? (
                  <>
                    <span className="tp-spinner" /> Loading...
                  </>
                ) : (
                  "Load more"
                )}
              </button>
            </div>
          )}
        </div>

      {/* Write a Review Modal */}
      {showWriteModal && (
        <div
          className="tp-modal-backdrop"
          onClick={() => setShowWriteModal(false)}
        >
          <div className="tp-modal" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="tp-modal-close"
              onClick={() => setShowWriteModal(false)}
              aria-label="Close modal"
            >
              ×
            </button>
            <h3 style={{ margin: "0 0 16px", fontSize: "18px" }}>
              Write a Review
            </h3>
            <form onSubmit={handleSubmitReview}>
              <div className="tp-form-group">
                <label className="tp-form-label">Overall Rating</label>
                <div className="tp-star-picker">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      className={`tp-star-pick-btn ${star <= formRating ? "is-selected" : ""}`}
                      onClick={() => setFormRating(star)}
                      aria-label={`Rate ${star} stars`}
                    >
                      ★
                    </button>
                  ))}
                </div>
              </div>

              <div className="tp-form-group">
                <label className="tp-form-label">Your Name *</label>
                <input
                  type="text"
                  className="tp-input"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Alex G."
                  required
                />
              </div>

              <div className="tp-form-group">
                <label className="tp-form-label">Email (optional)</label>
                <input
                  type="email"
                  className="tp-input"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>

              <div className="tp-form-group">
                <label className="tp-form-label">
                  Do you recommend this product?
                </label>
                <div style={{ display: "flex", gap: "16px", fontSize: "13px" }}>
                  <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <input
                      type="radio"
                      checked={formRecommends === true}
                      onChange={() => setFormRecommends(true)}
                    />
                    Yes
                  </label>
                  <label style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                    <input
                      type="radio"
                      checked={formRecommends === false}
                      onChange={() => setFormRecommends(false)}
                    />
                    No
                  </label>
                </div>
              </div>

              <div className="tp-form-group">
                <label className="tp-form-label">Your Review *</label>
                <textarea
                  className="tp-textarea"
                  value={formBody}
                  onChange={(e) => setFormBody(e.target.value)}
                  placeholder="Share your thoughts on scent, longevity, packaging..."
                  required
                />
              </div>

              <div className="tp-form-group">
                <label className="tp-form-label">
                  Add Photos or Videos (up to 6)
                </label>
                <div
                  className="tp-upload-zone"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Click to upload photos or videos (JPG, PNG, MP4, WebM)
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    onChange={handleFileSelect}
                    style={{ display: "none" }}
                  />
                </div>
                {selectedFiles.length > 0 && (
                  <div className="tp-upload-previews">
                    {selectedFiles.map((item, idx) => (
                      <div key={idx} className="tp-upload-preview-item">
                        {item.type === "video" ? (
                          <video src={item.previewUrl} muted />
                        ) : (
                          <img src={item.previewUrl} alt="Upload preview" />
                        )}
                        <button
                          type="button"
                          className="tp-upload-remove"
                          onClick={() => removeSelectedFile(idx)}
                          aria-label="Remove file"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {submitError && (
                <p style={{ color: "#b91c1c", fontSize: "13px", margin: "0 0 12px" }}>
                  {submitError}
                </p>
              )}

              <button
                type="submit"
                className="tp-submit-btn"
                disabled={submitting}
              >
                {submitting ? "Submitting..." : "Submit Review"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Media Lightbox Modal */}
      {activeLightboxItem && (
        <div
          className="tp-modal-backdrop"
          onClick={() => setLightboxIndex(null)}
        >
          <div className="tp-lightbox" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="tp-modal-close"
              onClick={() => setLightboxIndex(null)}
              aria-label="Close lightbox"
            >
              ×
            </button>
            <div className="tp-lightbox-media">
              {activeLightboxItem.type === "video" &&
              !activeLightboxItem.url.endsWith(".svg") ? (
                <video
                  src={activeLightboxItem.url}
                  controls
                  autoPlay
                  playsInline
                />
              ) : (
                <img
                  src={activeLightboxItem.url}
                  alt={activeLightboxItem.fileName || "Customer media"}
                />
              )}
            </div>
            <div className="tp-lightbox-info">
              <div style={{ fontWeight: 600, fontSize: "15px" }}>
                {activeLightboxItem.review?.authorName || "Customer"}
              </div>
              <StarRating
                rating={activeLightboxItem.review?.rating || 5}
                size={15}
              />
              <div className="tp-review-date">
                {activeLightboxItem.review?.createdAt
                  ? formatRelativeTime(activeLightboxItem.review.createdAt)
                  : ""}
              </div>
              <p className="tp-review-text">
                {activeLightboxItem.review?.body}
              </p>
              <div style={{ marginTop: "auto", display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  className="tp-load-more-btn"
                  style={{ padding: "6px 14px" }}
                  disabled={lightboxIndex <= 0}
                  onClick={() => setLightboxIndex((i) => Math.max(0, i - 1))}
                >
                  ← Prev
                </button>
                <button
                  type="button"
                  className="tp-load-more-btn"
                  style={{ padding: "6px 14px" }}
                  disabled={lightboxIndex >= filteredMedia.length - 1}
                  onClick={() =>
                    setLightboxIndex((i) =>
                      Math.min(filteredMedia.length - 1, i + 1),
                    )
                  }
                >
                  Next →
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

