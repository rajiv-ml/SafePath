import type { Decorator } from "@storybook/react-vite";
import { MemoryRouter } from "react-router-dom";
import "../index.css";
import "../pages/home.css";
import "../pages/dashboard.css";

export const withDashboard: Decorator = (Story) => (
  <MemoryRouter initialEntries={["/dashboard"]}>
    <div className="sp-dashboard">
      <main className="sp-width">
        <Story />
      </main>
    </div>
  </MemoryRouter>
);
