import { Box } from "@orderly.network/ui";
import { OrdersModule } from "@orderly.network/portfolio";
import { generatePageTitle } from "@/utils/utils";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import NexusPageHeader from "@/components/NexusPageHeader";

export default function PortfolioOrders() {
  const pageMeta = getPageMeta();
  const pageTitle = generatePageTitle("Orders");

  return (
    <>
      {renderSEOTags(pageMeta, pageTitle)}
      <NexusPageHeader eyebrow="Portfolio · Orders" title="Orders" sub="Open and past orders on your connected account. Orders appear here once you place your first trade." backHref="/portfolio" backLabel="Portfolio" />
      <Box
        className="nx-portfolio-box"
        p={6}
        pb={0}
        intensity={900}
        r="xl"
        width="100%"
        style={{
          minHeight: 379,
          maxHeight: 2560,
          overflow: "hidden",
          overflowX: "clip",
          height: "calc(100dvh - 48px - 29px - 48px)",
        }}
      >
        <OrdersModule.OrdersPage />
      </Box>
    </>
  );
}

