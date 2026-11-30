(() => {
  try {
    if (localStorage.getItem("tftclarity.admin.theme") === "dark") {
      document.documentElement.dataset.adminTheme = "dark";
    }
  } catch {
    // Ignore storage access restrictions.
  }
})();
