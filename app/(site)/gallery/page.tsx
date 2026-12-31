import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import GalleryShowcase from "@/components/GalleryShowcase";
import { getGallery } from "@/lib/gallery";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Gallery & Socials",
  description:
    "Inside Black Rose Lounge — real photographs of Suite 201 near Saro Maria Hotel alongside our latest socials, dispatches, and reviews.",
  alternates: { canonical: "/gallery" },
};

export default async function GalleryPage() {
  const { photos, socials, posts, source } = await getGallery();

  return (
    <>
      <Header />
      <main id="main">
        {source === "unavailable" ? (
          <section className="sec page-top"><div className="wrap">
            <h1>Gallery &amp; Socials</h1>
            <p role="status">The gallery is temporarily unavailable. Please try again later.</p>
          </div></section>
        ) : <GalleryShowcase photos={photos} socials={socials} posts={posts} />}
      </main>
      <Footer />
      <Link className="pill" href="/visit" id="pill">
        Reserve a table
      </Link>
    </>
  );
}
