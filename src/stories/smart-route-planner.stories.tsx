import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { SmartRoutePlanner } from "@/components/navigation/smart-route-planner";
import { withDashboard } from "./dashboard-decorator";
const meta = {
  title: "SafePath/SmartRoutePlanner",
  component: SmartRoutePlanner,
  parameters: { layout: "fullscreen" },
  decorators: [withDashboard],
  tags: ["autodocs"],
} satisfies Meta<typeof SmartRoutePlanner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const ChooseRoute: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const open = canvas.getByRole("button", { name: "Open Google Maps" });
    await expect(open).toBeDisabled();
    await userEvent.type(canvas.getByLabelText("Starting point"), "North");
    await userEvent.type(canvas.getByLabelText("Destination"), "South");
    await expect(open).toBeEnabled();
  },
};
