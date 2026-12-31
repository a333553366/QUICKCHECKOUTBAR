import { useState, useEffect } from "react";
import { useLoaderData, useSubmit, useNavigation, useActionData } from "react-router";
import {
  Page,
  Card,
  BlockStack,
  InlineStack,
  InlineGrid,
  Text,
  TextField,
  Select,
  Checkbox,
  Button,
  Banner,
  Box,
  Divider,
  Badge,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";
import {
  authenticate,
  MONTHLY_PLAN,
  ANNUAL_PLAN,
} from "../shopify.server";

// 正式上线收费设为 false；若需在开发店测试订阅流程可临时改为 true
const IS_TEST_BILLING = false;

const DEFAULT_SETTINGS = {
  enabled: true,
  triggerMode: "on_add", // "on_add" | "always_with_items"
  headingText: "Ready to complete your order?",
  checkoutBtnText: "Checkout Now →",
  showItemCount: true,
  showSubtotal: true,
  showViewCartLink: true,
  viewCartText: "View Cart",
  allowMinimize: true,
  bgColor: "#111827",
  textColor: "#FFFFFF",
  btnBgColor: "#10B981",
  btnTextColor: "#FFFFFF",
  borderRadius: "12",
};

const COLOR_PRESETS = [
  {
    name: "Midnight Dark",
    bgColor: "#111827",
    textColor: "#FFFFFF",
    btnBgColor: "#10B981",
    btnTextColor: "#FFFFFF",
  },
  {
    name: "Clean Light",
    bgColor: "#FFFFFF",
    textColor: "#111827",
    btnBgColor: "#111827",
    btnTextColor: "#FFFFFF",
  },
  {
    name: "Urgent Coral",
    bgColor: "#FFF1F2",
    textColor: "#881337",
    btnBgColor: "#E11D48",
    btnTextColor: "#FFFFFF",
  },
  {
    name: "Ocean Slate",
    bgColor: "#0F172A",
    textColor: "#F8FAFC",
    btnBgColor: "#3B82F6",
    btnTextColor: "#FFFFFF",
  },
];

export const loader = async ({ request }) => {
  const { admin, billing, session } = await authenticate.admin(request);

  let hasActivePayment = false;
  try {
    if (billing && typeof billing.check === "function") {
      const billingCheck = await billing.check({
        plans: [MONTHLY_PLAN, ANNUAL_PLAN],
        isTest: IS_TEST_BILLING,
      });
      hasActivePayment = Boolean(billingCheck?.hasActivePayment);
    }
  } catch (billingErr) {
    console.warn("Billing check bypassed:", billingErr?.message || billingErr);
  }

  const response = await admin.graphql(`
    query GetQuickCheckoutSettings {
      shop {
        id
        metafield(namespace: "velo_quick_checkout", key: "settings") {
          value
        }
      }
    }
  `);

  const responseJson = await response.json();
  const shopData = responseJson?.data?.shop;
  let savedSettings = {};

  if (shopData?.metafield?.value) {
    try {
      savedSettings = JSON.parse(shopData.metafield.value);
    } catch (e) {
      savedSettings = {};
    }
  }

  return {
    settings: { ...DEFAULT_SETTINGS, ...savedSettings },
    shopId: shopData?.id || "",
    shop: session.shop,
    apiKey: process.env.SHOPIFY_API_KEY || "",
    hasActivePayment,
  };
};

export const action = async ({ request }) => {
  const { admin, billing, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "save");

  // 发起订阅请求（月付 $78 / 年付 $798）
  if (intent === "subscribe") {
    try {
      const planType = String(formData.get("planType") ?? "monthly");
      const selectedPlan = planType === "annual" ? ANNUAL_PLAN : MONTHLY_PLAN;
      const returnUrl = `https://${session.shop}/admin/apps/${process.env.SHOPIFY_API_KEY}`;

      await billing.request({
        session,
        plan: selectedPlan,
        isTest: IS_TEST_BILLING,
        returnUrl,
      });
    } catch (error) {
      if (error instanceof Response) {
        const redirectUrl =
          error.headers.get("X-Shopify-API-Request-Failure-Reauthorize-Url") ||
          error.headers.get("Location");

        if (redirectUrl) {
          return { confirmationUrl: redirectUrl };
        }
        throw error;
      }
      throw error;
    }
  }

  const shopId = formData.get("shopId");
  const rawSettings = formData.get("settings");

  const response = await admin.graphql(
    `
    mutation SaveQuickCheckoutSettings($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields {
          id
          value
        }
        userErrors {
          field
          message
        }
      }
    }
  `,
    {
      variables: {
        metafields: [
          {
            ownerId: shopId,
            namespace: "velo_quick_checkout",
            key: "settings",
            type: "json",
            value: rawSettings,
          },
        ],
      },
    }
  );

  const result = await response.json();
  const errors = result?.data?.metafieldsSet?.userErrors || [];

  if (errors.length > 0) {
    return { status: "error", message: errors[0].message };
  }

  return { status: "success", message: "Quick Checkout Bar settings saved!" };
};

export default function Index() {
  const { settings: initialSettings, shopId, shop, apiKey, hasActivePayment } = useLoaderData();
  const actionData = useActionData();
  const submit = useSubmit();
  const navigation = useNavigation();

  const [formState, setFormState] = useState(initialSettings);

  const submittingIntent =
    navigation.state === "submitting"
      ? String(navigation.formData?.get("intent") ?? "")
      : "";
  const isSaving =
    navigation.state === "submitting" && submittingIntent !== "subscribe";
  const submittingPlan =
    submittingIntent === "subscribe"
      ? String(navigation.formData?.get("planType") ?? "")
      : null;

  useEffect(() => {
    setFormState(initialSettings);
  }, [initialSettings]);

  useEffect(() => {
    if (actionData?.confirmationUrl) {
      if (window.top) {
        window.top.location.href = actionData.confirmationUrl;
      } else {
        window.location.href = actionData.confirmationUrl;
      }
    }
  }, [actionData]);

  const updateField = (key, value) => {
    setFormState((prev) => ({ ...prev, [key]: value }));
  };

  const applyPreset = (preset) => {
    setFormState((prev) => ({
      ...prev,
      bgColor: preset.bgColor,
      textColor: preset.textColor,
      btnBgColor: preset.btnBgColor,
      btnTextColor: preset.btnTextColor,
    }));
  };

  const handleSave = () => {
    const formData = new FormData();
    formData.append("intent", "save");
    formData.append("shopId", shopId);
    formData.append("settings", JSON.stringify(formState));
    submit(formData, { method: "post" });
  };

  const handleSubscribe = (planType) => {
    submit({ intent: "subscribe", planType }, { method: "post" });
  };

  const themeEditorUrl = `https://${shop}/admin/themes/current/editor?context=apps&activateAppId=${apiKey}/quick-checkout-bar`;

  return (
    <Page
      title="Quick Checkout Bar"
      subtitle="Boost checkout conversions with a slide-up cart bar after shoppers add items."
      primaryAction={{
        content: "Save Settings",
        onAction: handleSave,
        loading: isSaving,
      }}
      secondaryActions={[
        {
          content: "Enable in Theme Editor",
          url: themeEditorUrl,
          target: "_blank",
        },
      ]}
    >
      <TitleBar title="Velo Quick Checkout Bar">
        <button variant="primary" onClick={handleSave} disabled={isSaving}>
          Save Settings
        </button>
      </TitleBar>

      <BlockStack gap="500">
        {actionData?.status === "success" && (
          <Banner tone="success" title={actionData.message} />
        )}
        {actionData?.status === "error" && (
          <Banner tone="critical" title={actionData.message} />
        )}

        {/* 双订阅计划展示区：月付 $78 / 年付 $798 */}
        <Card>
          <BlockStack gap="300">
            <InlineStack align="space-between" blockAlign="center">
              <InlineStack gap="200" blockAlign="center">
                <Text as="h2" variant="headingMd">
                  Subscription Plan
                </Text>
                <Badge tone={hasActivePayment ? "success" : undefined}>
                  {hasActivePayment ? "Pro Active" : "Free Plan"}
                </Badge>
              </InlineStack>
            </InlineStack>

            <Text as="p" variant="bodySm" tone="subdued">
              {hasActivePayment
                ? "Your Pro subscription is active. Enjoy unlimited quick checkout bar customization and priority support."
                : "Upgrade to Pro to unlock full customization, conversion triggers, and priority support."}
            </Text>

            {!hasActivePayment && (
              <InlineGrid columns={{ xs: 1, sm: 2 }} gap="400">
                <Box
                  padding="400"
                  borderWidth="025"
                  borderColor="border"
                  borderRadius="200"
                >
                  <BlockStack gap="300">
                    <Text as="h3" variant="headingSm">
                      Monthly Plan
                    </Text>
                    <InlineStack gap="100" blockAlign="baseline">
                      <Text as="span" variant="headingLg">
                        $78
                      </Text>
                      <Text as="span" variant="bodySm" tone="subdued">
                        / month
                      </Text>
                    </InlineStack>
                    <Text as="p" variant="bodySm" tone="subdued">
                      Billed every 30 days. Cancel anytime.
                    </Text>
                    <Button
                      variant="primary"
                      loading={submittingPlan === "monthly"}
                      disabled={Boolean(submittingPlan)}
                      onClick={() => handleSubscribe("monthly")}
                    >
                      Subscribe Monthly ($78/mo)
                    </Button>
                  </BlockStack>
                </Box>

                <Box
                  padding="400"
                  borderWidth="050"
                  borderColor="border-success"
                  background="bg-surface-success"
                  borderRadius="200"
                >
                  <BlockStack gap="300">
                    <InlineStack align="space-between" blockAlign="center">
                      <Text as="h3" variant="headingSm">
                        Annual Plan
                      </Text>
                      <Badge tone="success">Save ~15%</Badge>
                    </InlineStack>
                    <InlineStack gap="100" blockAlign="baseline">
                      <Text as="span" variant="headingLg">
                        $798
                      </Text>
                      <Text as="span" variant="bodySm" tone="subdued">
                        / year
                      </Text>
                    </InlineStack>
                    <Text as="p" variant="bodySm" tone="subdued">
                      $66.50/mo equivalent ($138 off per year). Billed once per year.
                    </Text>
                    <Button
                      variant="primary"
                      tone="success"
                      loading={submittingPlan === "annual"}
                      disabled={Boolean(submittingPlan)}
                      onClick={() => handleSubscribe("annual")}
                    >
                      Subscribe Annual ($798/yr)
                    </Button>
                  </BlockStack>
                </Box>
              </InlineGrid>
            )}
          </BlockStack>
        </Card>

        {/* 1. 顶部实时预览区 */}
        <Card>
          <BlockStack gap="300">
            <InlineStack align="space-between" blockAlign="center">
              <Text as="h2" variant="headingMd">
                Live Bottom Bar Preview
              </Text>
              <Badge tone={formState.enabled ? "success" : "attention"}>
                {formState.enabled ? "Active" : "Paused"}
              </Badge>
            </InlineStack>

            <Box
              padding="500"
              background="bg-surface-secondary"
              borderRadius="300"
            >
              <div
                style={{
                  backgroundColor: formState.bgColor,
                  color: formState.textColor,
                  borderRadius: `${formState.borderRadius}px`,
                  padding: "14px 20px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "12px",
                  boxShadow: "0 10px 25px rgba(0,0,0,0.15)",
                  border: "1px solid rgba(128,128,128,0.2)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "18px" }}>🛒</span>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "14px" }}>
                      {formState.headingText || "Ready to complete your order?"}
                    </div>
                    {(formState.showItemCount || formState.showSubtotal) && (
                      <div style={{ fontSize: "12px", opacity: 0.85, marginTop: "2px" }}>
                        {formState.showItemCount && "2 items"}
                        {formState.showItemCount && formState.showSubtotal && " · "}
                        {formState.showSubtotal && "$58.00"}
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  {formState.showViewCartLink && (
                    <span
                      style={{
                        fontSize: "13px",
                        textDecoration: "underline",
                        opacity: 0.85,
                        cursor: "pointer",
                      }}
                    >
                      {formState.viewCartText || "View Cart"}
                    </span>
                  )}
                  <span
                    style={{
                      backgroundColor: formState.btnBgColor,
                      color: formState.btnTextColor,
                      padding: "9px 18px",
                      borderRadius: `${Math.min(Number(formState.borderRadius), 8)}px`,
                      fontWeight: 600,
                      fontSize: "13px",
                      display: "inline-block",
                    }}
                  >
                    {formState.checkoutBtnText || "Checkout Now →"}
                  </span>
                  {formState.allowMinimize && (
                    <span
                      style={{
                        opacity: 0.7,
                        fontSize: "16px",
                        padding: "0 4px",
                        cursor: "pointer",
                      }}
                      title="Minimize bar"
                    >
                      ✕
                    </span>
                  )}
                </div>
              </div>
            </Box>
          </BlockStack>
        </Card>

        {/* 2. 左右双栏配置区 */}
        <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
          {/* 左侧：触发与文案设置 */}
          <Card>
            <BlockStack gap="400">
              <Text as="h2" variant="headingMd">
                Behavior & Content Settings
              </Text>

              <Checkbox
                label="Enable Quick Checkout Bar"
                checked={formState.enabled}
                onChange={(val) => updateField("enabled", val)}
              />

              <Select
                label="Display Trigger Mode"
                options={[
                  {
                    label: "Slide up right after Add to Cart (Recommended)",
                    value: "on_add",
                  },
                  {
                    label: "Always show whenever cart has items",
                    value: "always_with_items",
                  },
                ]}
                value={formState.triggerMode}
                onChange={(val) => updateField("triggerMode", val)}
              />

              <TextField
                label="Headline Text"
                value={formState.headingText}
                onChange={(val) => updateField("headingText", val)}
                autoComplete="off"
              />

              <TextField
                label="Checkout Button Label"
                value={formState.checkoutBtnText}
                onChange={(val) => updateField("checkoutBtnText", val)}
                autoComplete="off"
              />

              <Divider />

              <Checkbox
                label="Show cart item count (e.g., 2 items)"
                checked={formState.showItemCount}
                onChange={(val) => updateField("showItemCount", val)}
              />

              <Checkbox
                label="Show cart subtotal price"
                checked={formState.showSubtotal}
                onChange={(val) => updateField("showSubtotal", val)}
              />

              <Checkbox
                label="Show secondary 'View Cart' link"
                checked={formState.showViewCartLink}
                onChange={(val) => updateField("showViewCartLink", val)}
              />

              {formState.showViewCartLink && (
                <TextField
                  label="View Cart Link Text"
                  value={formState.viewCartText}
                  onChange={(val) => updateField("viewCartText", val)}
                  autoComplete="off"
                />
              )}

              <Checkbox
                label="Allow shoppers to minimize into a floating cart pill"
                checked={formState.allowMinimize}
                onChange={(val) => updateField("allowMinimize", val)}
              />
            </BlockStack>
          </Card>

          {/* 右侧：配色预设与外观样式 */}
          <Card>
            <BlockStack gap="400">
              <Text as="h2" variant="headingMd">
                Design & Color Presets
              </Text>

              <BlockStack gap="200">
                <Text as="span" variant="bodySm" tone="subdued">
                  Quick Color Presets
                </Text>
                <InlineStack gap="200" wrap>
                  {COLOR_PRESETS.map((preset) => (
                    <Button
                      key={preset.name}
                      size="slim"
                      onClick={() => applyPreset(preset)}
                    >
                      {preset.name}
                    </Button>
                  ))}
                </InlineStack>
              </BlockStack>

              <Divider />

              <InlineGrid columns={2} gap="300">
                <TextField
                  label="Bar Background Color"
                  value={formState.bgColor}
                  onChange={(val) => updateField("bgColor", val)}
                  prefix={
                    <span
                      style={{
                        display: "inline-block",
                        width: 14,
                        height: 14,
                        borderRadius: 3,
                        backgroundColor: formState.bgColor,
                        border: "1px solid #ccc",
                      }}
                    />
                  }
                  autoComplete="off"
                />

                <TextField
                  label="Bar Text Color"
                  value={formState.textColor}
                  onChange={(val) => updateField("textColor", val)}
                  prefix={
                    <span
                      style={{
                        display: "inline-block",
                        width: 14,
                        height: 14,
                        borderRadius: 3,
                        backgroundColor: formState.textColor,
                        border: "1px solid #ccc",
                      }}
                    />
                  }
                  autoComplete="off"
                />

                <TextField
                  label="Button Background"
                  value={formState.btnBgColor}
                  onChange={(val) => updateField("btnBgColor", val)}
                  prefix={
                    <span
                      style={{
                        display: "inline-block",
                        width: 14,
                        height: 14,
                        borderRadius: 3,
                        backgroundColor: formState.btnBgColor,
                        border: "1px solid #ccc",
                      }}
                    />
                  }
                  autoComplete="off"
                />

                <TextField
                  label="Button Text Color"
                  value={formState.btnTextColor}
                  onChange={(val) => updateField("btnTextColor", val)}
                  prefix={
                    <span
                      style={{
                        display: "inline-block",
                        width: 14,
                        height: 14,
                        borderRadius: 3,
                        backgroundColor: formState.btnTextColor,
                        border: "1px solid #ccc",
                      }}
                    />
                  }
                  autoComplete="off"
                />
              </InlineGrid>

              <Select
                label="Corner Style (Border Radius)"
                options={[
                  { label: "Rounded Card (12px)", value: "12" },
                  { label: "Subtle Rounded (6px)", value: "6" },
                  { label: "Sharp / Square (0px)", value: "0" },
                ]}
                value={formState.borderRadius}
                onChange={(val) => updateField("borderRadius", val)}
              />

              <Box paddingBlockStart="200">
                <Banner tone="info">
                  After saving your settings, click{" "}
                  <strong>Enable in Theme Editor</strong> at the top right and
                  toggle on <strong>Quick Checkout Bar</strong> under App embeds.
                </Banner>
              </Box>
            </BlockStack>
          </Card>
        </InlineGrid>
      </BlockStack>
    </Page>
  );
}
