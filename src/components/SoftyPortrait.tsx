import softyImage from "../assets/softy.png";

export function SoftyPortrait({ alt, className, loading = "lazy" }: {
  alt: string;
  className?: string;
  loading?: "eager" | "lazy";
}) {
  return <img className={className} src={softyImage} alt={alt} loading={loading} decoding="async" />;
}

