document.addEventListener('DOMContentLoaded', async function() {
    await loadAllTemplates();

    initAuth();
    initHomeAdmin();
    initProjectsAdmin();
    initBlogAdmin();
    initCourseDataAdmin();

    const homeDataResult = await loadHomeData();
    if (homeDataResult) {
        renderHomeContent(homeDataResult);
    }

    const data = await loadProjectsData();
    if (data) {
        renderProjects(data);
    }

    // The admin gear is only shown to a logged-in owner; the login box lives at /sk-login
    if (await checkAuthentication()) {
        showAdminMenu();
        if (window.location.pathname === '/sk-login') history.replaceState(null, '', '/');
    } else if (window.location.pathname === '/sk-login') {
        sessionStorage.setItem('pendingAdminPanel', 'none');
        document.getElementById('loginModal').classList.add('active');
    }

    const gearBtn = document.getElementById('adminGearButton');
    const dropdown = document.getElementById('adminDropdown');
    if (gearBtn && dropdown) {
        gearBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            dropdown.classList.toggle('open');
        });
        document.addEventListener('click', () => dropdown.classList.remove('open'));
        dropdown.addEventListener('click', () => dropdown.classList.remove('open'));
    }

    initBlogShortcut();
    initCourseShortcut();

    if (window.location.pathname === '/blog') {
        handleBlogAccess();
    }

    if (window.location.pathname === '/course') {
        handleCourseAccess();
    }
});
