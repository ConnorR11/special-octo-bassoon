import React from "react"

export default function ReviewTotalCard({ source, rating, count }) {
  const isTrustpilot = source === "trustpilot"
  const label = isTrustpilot ? "Trustpilot reviews" : "Google reviews"
  const formattedCount = count.toLocaleString("en-GB")

  return (
    <div className={`reviews-total-card ${isTrustpilot ? "trustpilot-card trustpilot-score-card" : "google-review-card"}`}>
      <div className="reviews-total-title">{label}</div>
      <div className="reviews-total-rating-row">
        <div className="reviews-total-rating">{rating}</div>
        <div className={`reviews-total-stars ${isTrustpilot ? "reviews-total-stars-trustpilot" : "reviews-total-stars-google"}`}>
          {[1, 2, 3, 4, 5].map((star) => (
            <span key={star}>{isTrustpilot ? "★" : "★"}</span>
          ))}
        </div>
      </div>
      <div className="reviews-total-count">{formattedCount} reviews</div>
      <div className="reviews-total-footer">
        Based on <strong>{formattedCount}</strong> {isTrustpilot ? "Trustpilot" : "Google"} reviews stored in the CRM.
      </div>
    </div>
  )
}
