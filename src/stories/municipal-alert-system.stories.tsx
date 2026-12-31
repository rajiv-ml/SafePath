import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { MunicipalAlertSystem } from "@/components/municipal/alert-system";
import { withDashboard } from "./dashboard-decorator";
const meta = {
  title: "SafePath/MunicipalAlertSystem",
  component: MunicipalAlertSystem,
  parameters: { layout: "fullscreen" },
  decorators: [withDashboard],
  tags: ["autodocs"],
} satisfies Meta<typeof MunicipalAlertSystem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { data: [] } };
export const FilterCity: Story = {
  args: {
    data: [
      {
        id: 10,
        city: "Mumbai",
        road: "Test Street",
        status: "reviewing",
        lat: null,
        lng: null,
        at: "2026-06-03T17:00:00Z",
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Test Street")).toBeVisible();
    await userEvent.selectOptions(canvas.getByLabelText("Filter city"), "Delhi");
    await expect(canvas.queryByText("Test Street")).toBeNull();
  },
};
