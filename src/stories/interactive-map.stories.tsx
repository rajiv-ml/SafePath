import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { InteractiveMap } from "@/components/map/interactive-map";
import { withDashboard } from "./dashboard-decorator";
const meta = {
  title: "SafePath/InteractiveMap",
  component: InteractiveMap,
  parameters: { layout: "fullscreen" },
  decorators: [withDashboard],
  tags: ["autodocs"],
} satisfies Meta<typeof InteractiveMap>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { data: [] } };
export const SelectReport: Story = {
  args: {
    data: [
      {
        id: 1,
        road: "Market Road",
        city: "Bengaluru",
        status: "submitted",
        lat: 12.96,
        lng: 77.6,
        at: "2026-06-03T17:00:00Z",
      },
      {
        id: 2,
        road: "Brigade Road",
        city: "Bengaluru",
        status: "reviewing",
        lat: 12.98,
        lng: 77.62,
        at: "2026-06-03T16:00:00Z",
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "1. Market Road, Submitted" }));
    await expect(canvas.getByRole("heading", { name: "Market Road" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Recent reports" }));
    await userEvent.type(canvas.getByRole("searchbox"), "Brigade");
    await expect(canvas.queryByRole("button", { name: "1. Market Road, Submitted" })).toBeNull();
    await expect(
      canvas.getByRole("button", { name: "2. Brigade Road, Under review" }),
    ).toHaveTextContent("2");
    await userEvent.click(canvas.getByText("Brigade Road"));
    await expect(canvas.getByText("#2")).toBeVisible();
  },
};
