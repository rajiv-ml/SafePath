import { higherConfidence, type Detection } from "@/lib/pothole-detection";
export function DetectionOverlay({ boxes }: { boxes: Detection[] }) {
  return (
    <>
      {boxes.map((box, index) => (
        <div
          className="pd-box"
          data-review={box.confidence < higherConfidence}
          data-right-edge={box.left > 0.8}
          key={index}
          aria-hidden="true"
          style={{
            left: box.left * 100 + "%",
            top: box.top * 100 + "%",
            width: box.width * 100 + "%",
            height: box.height * 100 + "%",
          }}
        >
          <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
            <path
              vectorEffect="non-scaling-stroke"
              d="M0 28V0H15 M85 0H100V28 M100 72V100H85 M15 100H0V72"
            />
          </svg>
          <span className={box.top < 0.1 ? "pd-inside" : ""}>{index + 1}</span>
        </div>
      ))}
    </>
  );
}
