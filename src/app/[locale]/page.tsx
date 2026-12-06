import type { Metadata } from "next";

import Landing from "../(components)/Pages/Landing";
import PageWrapper from "../(components)/utils/PageWrapper";
import { buildPageMetadata } from "../../utils/Seo/seo.util";

const TITLE = "Crafti Nagma — Handmade Crochet & Embroidery";
const DESCRIPTION =
  "Shop handmade crochet gifts, embroidery hoops, and custom decor. Made with love by Crafti Nagma";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;

  return buildPageMetadata({
    locale,
    path: "/",
    title: TITLE,
    description: DESCRIPTION,
  });
}

export default function Home() {
  return (
    <PageWrapper variant="hero">
      <Landing />
    </PageWrapper>
  );
}
