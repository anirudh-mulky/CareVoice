import { cn } from "@/shared/lib/utils";

type Variant = "staff" | "patient" | "hero";

const BLOBS: Record<Variant, { className: string; color: string }[]> = {
  staff: [
    { className: "-top-48 -left-40 size-[44rem]", color: "oklch(0.78 0.1 165 / 0.7)" },
    { className: "top-[20%] -right-48 size-[40rem]", color: "oklch(0.86 0.1 80 / 0.75)" },
    { className: "-bottom-56 left-[25%] size-[38rem]", color: "oklch(0.82 0.07 220 / 0.5)" },
    { className: "top-[55%] left-[-10%] size-[26rem]", color: "oklch(0.86 0.07 30 / 0.4)" },
  ],
  patient: [
    { className: "-top-40 -right-32 size-[30rem]", color: "oklch(0.76 0.11 165 / 0.7)" },
    { className: "top-[38%] -left-40 size-[28rem]", color: "oklch(0.86 0.1 80 / 0.75)" },
    { className: "-bottom-32 right-[-10%] size-[26rem]", color: "oklch(0.84 0.08 30 / 0.45)" },
  ],
  hero: [
    { className: "-top-56 left-[-12%] size-[50rem]", color: "oklch(0.76 0.11 165 / 0.75)" },
    { className: "top-[5%] right-[-14%] size-[46rem]", color: "oklch(0.86 0.11 80 / 0.8)" },
    { className: "bottom-[-25%] left-[28%] size-[42rem]", color: "oklch(0.83 0.08 25 / 0.5)" },
    { className: "top-[45%] right-[20%] size-[24rem]", color: "oklch(0.82 0.07 220 / 0.4)" },
  ],
};

/** Soft-focus photographs painted for CareVoice (see public/images), one per surface. */
const PHOTOS: Partial<Record<Variant, { src: string; className: string }>> = {
  hero: { src: "/images/hero-botanical.webp", className: "inset-0 h-full opacity-90" },
  patient: {
    src: "/images/patient-morning.webp",
    className: "inset-x-0 top-0 h-[70svh] opacity-95 [mask-image:linear-gradient(to_bottom,black_45%,transparent)]",
  },
};

/**
 * The soft wash behind every screen: a blurred photograph where one fits, a few slow-drifting
 * colour fields and a fine grain. Fixed and behind everything; purely decorative.
 */
export function Ambient({ variant = "staff" }: { variant?: Variant }) {
  const photo = PHOTOS[variant];
  return (
    <div aria-hidden className="grain pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {photo && (
        <img
          src={photo.src}
          alt=""
          decoding="async"
          className={cn("absolute w-full scale-105 object-cover", photo.className)}
        />
      )}
      {/* A light veil keeps text on top of the photograph easy to read. */}
      {photo && <div className="absolute inset-0 bg-[oklch(0.975_0.005_85/0.38)]" />}
      {BLOBS[variant].map((blob, i) => (
        <div
          key={i}
          className={cn("animate-drift absolute rounded-full blur-3xl", photo && "opacity-35", blob.className)}
          style={{ background: `radial-gradient(circle at center, ${blob.color}, transparent 68%)`, animationDelay: `${i * -7}s` }}
        />
      ))}
    </div>
  );
}
