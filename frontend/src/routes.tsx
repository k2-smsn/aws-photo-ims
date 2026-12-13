import { createBrowserRouter } from "react-router";
import { Layout } from "./components/Layout.tsx";
import { HomePage } from "./pages/public/HomePage.tsx";
import { NotFoundPage } from "./pages/public/NotFoundPage.tsx";

// Every page renders inside the shared layout. Customer, staff and admin areas get their own guarded routes.
export const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <HomePage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);
