"use client";

import Account from "@/features/storefront/Account";

export default function StorefrontBridges({showBenefits = true}: {showBenefits?: boolean}) {
  return <Account showBenefits={showBenefits}/>;
}
