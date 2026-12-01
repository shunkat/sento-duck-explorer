import { loading } from "./view/loading";

// HTML/CSS already shows the duck while the larger game chunk is fetched.
void import("./main").catch((error) => {
  console.error("Game startup failed.", error);
  loading.fail();
});
