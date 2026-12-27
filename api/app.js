// Vercel entry point: serves the API and the chat relay.
// Set before app.js loads, in case the project hides Vercel's system variables.
process.env.VERCEL ||= "1";

const { default: server } = await import("../app.js");

export default server;
