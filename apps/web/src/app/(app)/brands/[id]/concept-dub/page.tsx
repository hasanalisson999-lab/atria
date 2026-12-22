import { notFound } from "next/navigation";
import { BrandProfilePage } from "./profile";

export const metadata = { title: "Brand profile · Dub-inspired concept", robots: { index: false, follow: false } };

export default function BrandPreview({ params }: { params: Promise<{ id: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  return <BrandProfilePage params={params} preview />;
}
