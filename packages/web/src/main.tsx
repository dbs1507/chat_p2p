import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import { ChatRuntimeProvider } from "./lib/chat-runtime";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ChatRuntimeProvider>
      <App />
    </ChatRuntimeProvider>
  </React.StrictMode>
);
