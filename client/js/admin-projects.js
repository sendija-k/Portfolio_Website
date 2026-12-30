function initProjectsAdmin() {
    const adminProjectsButton = document.getElementById('adminProjectsButton');
    const projectsAdminModal  = document.getElementById('projectsAdminModal');
    const closeProjectsAdminModal = document.getElementById('closeProjectsAdminModal');

    if (!adminProjectsButton || !projectsAdminModal || !closeProjectsAdminModal) {
        console.error('Projects admin elements not found');
        return;
    }

    adminProjectsButton.addEventListener('click', async () => {
        const isAuthenticated = await checkAuthentication();
        if (isAuthenticated) {
            projectsAdminModal.classList.add('active');
            loadAdminProjects();
        } else {
            document.getElementById('loginModal').classList.add('active');
            sessionStorage.setItem('pendingAdminPanel', 'projects');
        }
    });

    closeProjectsAdminModal.addEventListener('click', () => {
        projectsAdminModal.classList.remove('active');
    });

    projectsAdminModal.addEventListener('click', (e) => {
        if (e.target === projectsAdminModal) projectsAdminModal.classList.remove('active');
    });

    const adminTabButtons  = document.querySelectorAll('.admin-tab-button');
    const adminTabContents = document.querySelectorAll('.admin-tab-content');

    adminTabButtons.forEach(button => {
        button.addEventListener('click', function() {
            const targetTab = this.getAttribute('data-admin-tab');
            adminTabButtons.forEach(btn => btn.classList.remove('active'));
            adminTabContents.forEach(content => content.classList.remove('active'));
            this.classList.add('active');
            document.getElementById(`admin-${targetTab}`).classList.add('active');
        });
    });

    const editProjectSelect = document.getElementById('editProjectSelect');
    if (editProjectSelect) {
        editProjectSelect.addEventListener('change', function() {
            if (this.value) {
                loadProjectForEdit(this.value);
            } else {
                document.getElementById('editProjectForm').style.display = 'none';
            }
        });
    }

    const addProjectForm = document.getElementById('addProjectForm');
    if (addProjectForm) {
        addProjectForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const formData = new FormData(e.target);

            const existingIds = projectsData.projects.map(p => parseInt(p.id.replace(/\D/g, ''))).filter(n => !isNaN(n));
            const maxId = existingIds.length ? Math.max(...existingIds) : 0;
            const newId = `proj-${maxId + 1}`;

            const newProject = { id: newId, ...readProjectForm(formData) };

            projectsData.projects.push(newProject);
            if (!(await saveProjectsData())) return;
            renderProjects(projectsData);
            loadAdminProjects();
            e.target.reset();
            alert('Project added successfully!');
        });
    }

    const editProjectForm = document.getElementById('editProjectForm');
    if (editProjectForm) {
        editProjectForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const formData = new FormData(e.target);
            const projectId = formData.get('id');
            const idx = projectsData.projects.findIndex(p => p.id === projectId);
            if (idx === -1) return;

            const previous = projectsData.projects[idx];
            const updated = { ...previous, ...readProjectForm(formData) };
            // titleBreak is a hand-made line-broken title; drop it once the title is edited
            if (updated.title !== previous.title) delete updated.titleBreak;
            projectsData.projects[idx] = updated;

            if (!(await saveProjectsData())) return;
            renderProjects(projectsData);
            loadAdminProjects();
            alert('Project updated successfully!');
        });
    }

    const deleteProjectBtn = document.getElementById('deleteProjectBtn');
    if (deleteProjectBtn) {
        deleteProjectBtn.addEventListener('click', async () => {
            const projectId = document.getElementById('editProjectForm').elements['id'].value;
            if (!confirm('Are you sure you want to delete this project?')) return;

            projectsData.projects = projectsData.projects.filter(p => p.id !== projectId);
            if (!(await saveProjectsData())) return;
            renderProjects(projectsData);
            loadAdminProjects();
            document.getElementById('editProjectForm').style.display = 'none';
            document.getElementById('editProjectSelect').value = '';
            alert('Project deleted successfully!');
        });
    }
}

// Fields shared by the Add and Edit forms. Optional fields are removed when left empty.
function readProjectForm(formData) {
    const project = {
        title: formData.get('title'),
        metric: formData.get('metric'),
        metricLabel: formData.get('metricLabel'),
        description: formData.get('description'),
        description2: formData.get('description2') || '',
        tags: formData.get('tags').split(',').map(t => t.trim()).filter(t => t),
        github: formData.get('github'),
    };
    for (const key of ['linkLabel', 'image', 'imageAlt']) {
        const value = (formData.get(key) || '').trim();
        project[key] = value || undefined; // undefined keys are dropped by JSON.stringify
    }
    return project;
}

function loadAdminProjects() {
    if (!projectsData || !projectsData.projects) return;

    const projects = projectsData.projects;
    const featuredId = (projects.find(p => !p.hidden) || {}).id;
    const projectsList = document.getElementById('projectsList');
    projectsList.innerHTML = projects.map((project, idx) => `
        <div class="project-item${project.hidden ? ' is-hidden' : ''}">
            <div class="project-item-info">
                <h4>${esc(project.title)}
                    ${project.id === featuredId ? '<span class="project-badge">Featured</span>' : ''}
                    ${project.hidden ? '<span class="project-badge">Hidden</span>' : ''}
                </h4>
                <p>${esc(project.description)}</p>
                <p><strong>Tags:</strong> ${esc((project.tags || []).join(', '))}</p>
                ${project.metric ? `<p><strong>Metric:</strong> ${esc(project.metric)} — ${esc(project.metricLabel || '')}</p>` : ''}
            </div>
            <div class="project-item-actions">
                <button class="btn-secondary" title="Move up" aria-label="Move ${esc(project.title)} up" ${idx === 0 ? 'disabled' : ''} onclick="moveProject('${project.id}', -1)">↑</button>
                <button class="btn-secondary" title="Move down" aria-label="Move ${esc(project.title)} down" ${idx === projects.length - 1 ? 'disabled' : ''} onclick="moveProject('${project.id}', 1)">↓</button>
                <button class="btn-secondary" onclick="toggleProjectHidden('${project.id}')">${project.hidden ? 'Show' : 'Hide'}</button>
                <button class="btn-secondary" onclick="editProject('${project.id}')">Edit</button>
            </div>
        </div>
    `).join('');

    const editProjectSelect = document.getElementById('editProjectSelect');
    editProjectSelect.innerHTML = '<option value="">-- Select a project --</option>' +
        projects.map(p => `<option value="${esc(p.id)}">${esc(p.title)}${p.hidden ? ' (hidden)' : ''}</option>`).join('');
    editProjectSelect.value = '';
    document.getElementById('editProjectForm').style.display = 'none';
}

// Reorder and hide/show save immediately; the list and the page re-render from the saved data
async function updateProjects(change) {
    const before = JSON.stringify(projectsData.projects);
    change();
    if (!(await saveProjectsData())) {
        projectsData.projects = JSON.parse(before);
        return;
    }
    renderProjects(projectsData);
    loadAdminProjects();
}

function moveProject(projectId, direction) {
    const list = projectsData.projects;
    const idx = list.findIndex(p => p.id === projectId);
    const target = idx + direction;
    if (idx === -1 || target < 0 || target >= list.length) return;
    updateProjects(() => { [list[idx], list[target]] = [list[target], list[idx]]; });
}

function toggleProjectHidden(projectId) {
    const project = projectsData.projects.find(p => p.id === projectId);
    if (!project) return;
    updateProjects(() => {
        if (project.hidden) delete project.hidden;
        else project.hidden = true;
    });
}

function editProject(projectId) {
    const adminTabButtons  = document.querySelectorAll('.admin-tab-button');
    const adminTabContents = document.querySelectorAll('.admin-tab-content');
    adminTabButtons.forEach(btn => btn.classList.remove('active'));
    adminTabContents.forEach(content => content.classList.remove('active'));
    document.querySelector('[data-admin-tab="edit"]').classList.add('active');
    document.getElementById('admin-edit').classList.add('active');
    document.getElementById('editProjectSelect').value = projectId;
    loadProjectForEdit(projectId);
}

function loadProjectForEdit(projectId) {
    const project = projectsData.projects.find(p => p.id === projectId);
    if (!project) return;

    const form = document.getElementById('editProjectForm');
    form.style.display = 'block';
    form.elements['id'].value          = project.id;
    form.elements['title'].value       = project.title;
    form.elements['metric'].value      = project.metric || '';
    form.elements['metricLabel'].value = project.metricLabel || '';
    form.elements['description'].value = project.description;
    form.elements['description2'].value = project.description2 || '';
    form.elements['tags'].value        = (project.tags || project.tools || []).join(', ');
    form.elements['github'].value      = project.github || project.githubUrl || '';
    form.elements['linkLabel'].value   = project.linkLabel || '';
    form.elements['image'].value       = project.image || '';
    form.elements['imageAlt'].value    = project.imageAlt || '';
}
