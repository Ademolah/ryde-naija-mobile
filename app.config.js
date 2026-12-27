module.exports = ({ config }) => {
  const apiKey = (process.env.GOOGLE_MAPS_ANDROID_API_KEY || "").trim();
  const existingPlugins = config.plugins || [];

  const plugins = existingPlugins.map((plugin) => {
    const name = Array.isArray(plugin) ? plugin[0] : plugin;
    if (name === "react-native-maps") {
      const opts = Array.isArray(plugin) ? { ...(plugin[1] || {}) } : {};
      if (apiKey) {
        opts.androidGoogleMapsApiKey = apiKey;
      }
      return Object.keys(opts).length > 0
        ? ["react-native-maps", opts]
        : "react-native-maps";
    }
    return plugin;
  });

  const hasMapsPlugin = plugins.some(
    (plugin) => (Array.isArray(plugin) ? plugin[0] : plugin) === "react-native-maps"
  );
  if (!hasMapsPlugin && apiKey) {
    plugins.push(["react-native-maps", { androidGoogleMapsApiKey: apiKey }]);
  }

  return {
    ...config,
    plugins,
  };
};
