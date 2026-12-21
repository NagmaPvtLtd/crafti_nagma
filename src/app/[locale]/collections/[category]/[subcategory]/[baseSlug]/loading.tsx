import CustomLoader from "../../../../../(components)/CustomLoader";
import PageWrapper from "../../../../../(components)/utils/PageWrapper";

/* The product route loads its variant on the server before rendering, which can
   take a moment. This boundary replaces the page immediately on navigation, so
   a card click gives instant feedback instead of looking like nothing happened. */
export default function LoadingProduct() {
  return (
    <PageWrapper variant="hero" position="fixed">
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10 sm:pb-16">
        <CustomLoader fullScreen={false} />
      </div>
    </PageWrapper>
  );
}
