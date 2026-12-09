class Custom extends DeviceService
{
    constructor(controller, instance)
    {
        super(controller, 'custom', instance);
    }

    updatePage()
    {
        document.querySelector('#serviceVersion').innerHTML = this.version ? 'Custom ' + this.version : '<i>unknown</i>';
    }

    parseMessage(list, message)
    {
        switch (list[0])
        {
            case 'status':
            {
                let check = Object.keys(this.devices).length ? false : true;

                this.names = message.names;
                this.version = message.version;

                message.devices.forEach(device =>
                {
                    if (!device.name)
                        device.name = device.id;

                    if (!this.devices[device.id])
                    {
                        let item = this.names ? device.name : device.id;

                        this.devices[device.id] = new Device(this.service, device.id);
                        this.controller.socket.subscribe('expose/' + this.service + '/' + item);
                        this.controller.socket.subscribe('device/' + this.service + '/' + item);

                        check = true;
                    }
                    else if (this.names && this.devices[device.id].info.name != device.name)
                    {
                        this.controller.socket.unsubscribe('expose/' + this.service + '/' + this.devices[device.id].info.name);
                        this.controller.socket.unsubscribe('device/' + this.service + '/' + this.devices[device.id].info.name);
                        this.controller.socket.subscribe('expose/' + this.service + '/' + device.name);
                        this.controller.socket.subscribe('device/' + this.service + '/' + device.name);
                    }

                    this.devices[device.id].info = device;

                    if (this.controller.service != this.service || this.devices[device.id] != this.device)
                        return;

                    this.showDeviceInfo(this.device);
                });

                Object.keys(this.devices).filter(id => !message.devices.filter(device => device.id == id).length).forEach(id =>
                {
                    delete this.devices[id];
                    check = true;
                });

                if (this.controller.service == this.service)
                {
                    if (check)
                        this.controller.showPage(this.controller.page);

                    this.updatePage();
                }

                this.ready = true;
                break;
            }

            default:
                super.parseMessage(list, message);
                break;
        }
    }

    showPage(data)
    {
        let menu = document.querySelector('.menu');
        let list = data ? data.split(/=(.*)/) : new Array();
        let device;

        menu.innerHTML  = '<span id="list"><i class="mdi-menu"></i> List</span>';
        menu.innerHTML += '<span id="add"><i class="mdi-plus"></i> Add</span>';
        menu.innerHTML += '<span id="import" class="mobileHidden"><i class="mdi-upload"></i> Import</span>';

        menu.querySelector('#list').addEventListener('click', function() { this.controller.showPage(this.service); }.bind(this));
        menu.querySelector('#add').addEventListener('click', function() { this.showDeviceEdit(); }.bind(this));

        menu.querySelector('#import').addEventListener('click', function()
        {
            loadFile(function(data)
            {
                let random = randomString(4);
                let device = {cloud: false, discovery: false, name: 'Device ' + random, id: 'custom-' + random, ...data};
                this.controller.setPage(this.service + '?device=' + device.id);
                this.serviceCommand({action: 'updateDevice', data: device});

            }.bind(this));

        }.bind(this));

        if (list[0] == 'device')
            device = this.devices[list[1]];

        if (device)
            this.showDeviceInfo(device);
        else
            this.showDeviceList();

        this.device = device;
        this.updatePage();
    }

    showDeviceList()
    {
        this.controller.setPage(this.service);

        if (!Object.keys(this.devices).length)
        {
            this.content.innerHTML = '<div class="emptyList">' + this.service + ' devices list is empty</div>';
            return;
        }

        loadHTML('html/custom/deviceList.html', this, this.content, function()
        {
            let table = this.content.querySelector('.deviceList table');

            Object.keys(this.devices).forEach(id =>
            {
                let device = this.devices[id];
                let row = table.querySelector('tbody').insertRow();

                row.dataset.device = this.service + '/' + device.id;
                row.addEventListener('click', function() { this.controller.showPage(this.service + '?device=' + device.id); }.bind(this));

                for (let i = 0; i < 6; i++)
                {
                    let cell = row.insertCell();

                    switch (i)
                    {
                        case 0:

                            cell.innerHTML = device.info.name;
                            cell.colSpan = 2;

                            if (device.info.note)
                                row.title = device.info.note;

                            break;

                        case 1: cell.innerHTML = device.id; cell.classList.add('mobileHidden'); break;
                        case 2: cell.innerHTML = '<span class="value">' + device.info.exposes.length + '</span>'; cell.classList.add('center'); break;
                        case 3: cell.innerHTML = this.parseValue(device.info, 'real'); cell.classList.add('center'); break;
                        case 4: cell.innerHTML = this.parseValue(device.info, 'discovery'); cell.classList.add('center', 'mobileHidden'); break;
                        case 5: cell.innerHTML = this.parseValue(device.info, 'cloud'); cell.classList.add('center', 'mobileHidden'); break;
                    }
                }
            });

            table.querySelectorAll('th.sort').forEach(cell => cell.addEventListener('click', function() { sortTable(table, this.dataset.index); localStorage.setItem('homedCustomSort', this.dataset.index); }) );
            sortTable(table, localStorage.getItem('homedCustomSort') ?? 0);
            addTableSearch(table, 'devices', 'device', 7, [0, 1]);
        });
    }

    showDeviceEdit(device)
    {
        let add = false;

        if (!device)
        {
            let random = randomString(4);
            device = {info: {name: 'Device ' + random, id: 'custom-' + random, exposes: ['switch'], active: true}};
            add = true;
        }

        loadHTML('html/custom/deviceEdit.html', this, modal.querySelector('.data'), function()
        {
            modal.querySelector('.name').innerHTML = device.info.name;
            modal.querySelector('input[name="name"]').value = device.info.name;
            modal.querySelector('textarea[name="note"]').value = device.info.note ?? '';
            modal.querySelector('input[name="id"]').value = device.info.id;
            modal.querySelector('input[name="exposes"]').value = device.info.exposes.join(', ');
            modal.querySelector('textarea[name="options"]').value = device.info.options ? JSON.stringify(device.info.options, null, 2) : '';
            modal.querySelector('textarea[name="bindings"]').value = device.info.bindings ? JSON.stringify(device.info.bindings, null, 2) : '';
            modal.querySelector('input[name="availabilityTopic"]').value = device.info.availabilityTopic ?? '';
            modal.querySelector('textarea[name="availabilityPattern"]').value = device.info.availabilityPattern ?? '';

            modal.querySelector('input[name="real"]').closest('label').style.display = device.info.service ? 'none' : 'block';
            modal.querySelector('input[name="real"]').checked = device.info.real;
            modal.querySelector('input[name="real"]').addEventListener('click', function() { modal.querySelector('.real').style.display = this.checked ? 'block' : 'none'; });

            modal.querySelector('input[name="discovery"]').checked = device.info.discovery;
            modal.querySelector('input[name="cloud"]').checked = device.info.cloud;
            modal.querySelector('input[name="active"]').checked = device.info.active;

            modal.querySelector('.config').style.display = device.info.service ? 'none' : 'block';
            modal.querySelector('.real').style.display = device.info.real ? 'block' : 'none';

            modal.querySelector('.save').addEventListener('click', function()
            {
                let form = formData(modal.querySelector('form'));

                if (form.exposes)
                    form.exposes = form.exposes.split(',').map(item =>item.trim());
                else
                    delete form.exposes;

                if (form.options)
                    try { form.options = JSON.parse(form.options); } catch { modal.querySelector('textarea[name="options"]').classList.add('error'); return; }
                else
                    delete form.options;

                if (form.bindings)
                    try { form.bindings = JSON.parse(form.bindings); } catch { modal.querySelector('textarea[name="bindings"]').classList.add('error'); return; }
                else
                    delete form.bindings;

                if (add)
                    this.controller.setPage(this.service + '?device=' + form.id);

                this.serviceCommand({action: 'updateDevice', device: add ? null : device.id, data: form});

            }.bind(this));

            modal.querySelector('textarea[name="options"]').addEventListener('input', function() { this.classList.remove('error'); });
            modal.querySelector('textarea[name="bindings"]').addEventListener('input', function() { this.classList.remove('error'); });
            modal.querySelector('.cancel').addEventListener('click', function() { showModal(false); });
            showModal(true, 'input[name="name"]');
        });
    }
}
