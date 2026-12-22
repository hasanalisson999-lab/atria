import { BrandProfilePage } from "./concept-dub/profile";

export const metadata = { title: "Brand" };

export default function BrandPage({ params }: { params: Promise<{ id: string }> }) {
  return <BrandProfilePage params={params} />;
}