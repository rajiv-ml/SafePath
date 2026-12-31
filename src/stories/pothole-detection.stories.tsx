import type { Meta, StoryObj } from "@storybook/react-vite";
import { MemoryRouter } from "react-router-dom";
import { expect, userEvent, within } from "storybook/test";
import PotholeDetection from "@/pages/pothole-detection";
import { Detection, DetectionError, parseDetections } from "@/lib/pothole-detection";
import "../index.css";
import "../pages/home.css";

const meta = {
  title: "SafePath/PotholeDetector",
  component: PotholeDetection,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <MemoryRouter>
        <Story />
      </MemoryRouter>
    ),
  ],
  // Every story runs locally, including manual interaction in the Storybook UI.
  args: { analyzePhoto: async () => [] },
} satisfies Meta<typeof PotholeDetection>;
export default meta;
type Story = StoryObj<typeof PotholeDetection>;

function testImage(name: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 400;
  canvas.height = 300;
  const bytes = atob(canvas.toDataURL().split(",")[1]);
  return new File([Uint8Array.from(bytes, (char) => char.charCodeAt(0))], name, {
    type: "image/png",
  });
}

export const Example: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByAltText(/water-filled pothole/)).toBeVisible();
    await expect(canvasElement.querySelectorAll(".pd-box")).toHaveLength(0);
    await userEvent.click(canvas.getByRole("button", { name: "Next photo" }));
    await expect(canvas.getByAltText(/busy intersection/)).toBeVisible();
    await expect(canvasElement.querySelectorAll(".pd-box")).toHaveLength(0);
    await userEvent.click(canvas.getByRole("button", { name: "Previous photo" }));
    await expect(canvas.getByAltText(/water-filled pothole/)).toBeVisible();
    await expect(canvasElement.querySelectorAll(".pd-box")).toHaveLength(0);
  },
};

const image = { width: 200, height: 150 };
const prediction = { class: "Pothole", confidence: 0.92, x: 50, y: 50, width: 20, height: 10 };

export const ScaledDetection: Story = {
  args: {
    analyzePhoto: async (photo) => parseDetections({ image, predictions: [prediction] }, photo),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(canvas.getByLabelText("Choose a road photo"), testImage("road.png"));
    await expect(await canvas.findByAltText("Selected road photo")).toBeVisible();
    await expect(canvas.getByText(/Low resolution/)).toBeVisible();
    await expect(canvas.getByText(/looks washed out/)).toBeVisible();
    await expect(canvasElement.querySelector(".pd-box")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Detect potholes" }));
    await expect(await canvas.findByText("Box 40 × 20 px")).toBeVisible();
    await expect(canvas.getByText("92.0% confidence")).toBeVisible();
    const box = canvasElement.querySelector(".pd-box")!.getBoundingClientRect();
    const photo = canvas.getByAltText("Selected road photo").getBoundingClientRect();
    await expect((box.left - photo.left) / photo.width).toBeCloseTo(0.2, 3);
    await expect((box.top - photo.top) / photo.height).toBeCloseTo(0.3, 3);
  },
};

export const InvalidResponse: Story = {
  args: { analyzePhoto: async (photo) => parseDetections({ image }, photo) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(
      canvas.getByLabelText("Choose a road photo"),
      testImage("bad-result.png"),
    );
    await userEvent.click(await canvas.findByRole("button", { name: "Detect potholes" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("unexpected result");
    await expect(canvas.queryByText("No potholes detected")).toBeNull();
    await expect(canvas.getByRole("button", { name: "Try again" })).toBeEnabled();
    for (const patch of [
      { width: 0 },
      { x: NaN },
      { height: -1 },
      { confidence: 1.2 },
      { class: "car" },
    ]) {
      await expect(() =>
        parseDetections({ image, predictions: [{ ...prediction, ...patch }] }, image),
      ).toThrow(DetectionError);
    }
  },
};

export const ReplacePendingPhoto: Story = {
  args: {
    analyzePhoto: (_, signal) =>
      new Promise<Detection[]>((resolve) => {
        // Simulate a client that still delivers its previous result after cancellation.
        signal.addEventListener(
          "abort",
          () => resolve(parseDetections({ predictions: [prediction] }, image)),
          { once: true },
        );
      }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByLabelText("Choose a road photo");
    await userEvent.upload(input, testImage("first.png"));
    await userEvent.click(await canvas.findByRole("button", { name: "Detect potholes" }));
    await expect(await canvas.findByRole("button", { name: "Cancel analysis" })).toBeEnabled();
    await userEvent.upload(input, testImage("second.png"));
    await expect(await canvas.findByText("second.png")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Detect potholes" })).toBeEnabled();
    await expect(canvasElement.querySelector(".pd-box")).toBeNull();
  },
};

export const NoDetections: Story = {
  args: { analyzePhoto: async (photo) => parseDetections({ predictions: [] }, photo) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(canvas.getByLabelText("Choose a road photo"), testImage("clear.png"));
    await userEvent.click(await canvas.findByRole("button", { name: "Detect potholes" }));
    await expect(await canvas.findByText("No potholes detected")).toBeVisible();
    await expect(canvas.queryByRole("alert")).toBeNull();
  },
};
