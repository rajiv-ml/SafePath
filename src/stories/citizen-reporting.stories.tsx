import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { CitizenReporting } from "@/components/reporting/citizen-reporting";
import { withDashboard } from "./dashboard-decorator";
const meta = {
  title: "SafePath/CitizenReporting",
  component: CitizenReporting,
  parameters: { layout: "fullscreen" },
  decorators: [withDashboard],
  tags: ["autodocs"],
} satisfies Meta<typeof CitizenReporting>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const InvalidReceipt: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const code = canvas.getByLabelText("Receipt code");
    await userEvent.clear(code);
    await userEvent.type(code, "SP-incomplete");
    await userEvent.click(canvas.getByRole("button", { name: "Check status" }));
    await expect(canvas.getByRole("alert")).toHaveTextContent("Enter the full receipt code");
    await userEvent.clear(code);
    await expect(canvas.queryByRole("alert")).toBeNull();
  },
};
export const BlankDetails: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText("Location"), "     ");
    await userEvent.type(canvas.getByLabelText("Description"), "     ");
    await userEvent.click(canvas.getByRole("button", { name: "Submit report" }));
    await expect(canvas.getByRole("alert")).toHaveTextContent("Enter a location");
  },
};
export const PrepareDraft: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const copy = canvas.getByRole("button", { name: "Copy text" });
    await expect(copy).toBeDisabled();
    await userEvent.type(canvas.getByLabelText("Location"), "Park lane");
    await expect(canvas.getByText("Park lane")).toBeVisible();
    await expect(copy).toBeEnabled();
  },
};
