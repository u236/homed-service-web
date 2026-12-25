class BLE extends DeviceService
{
    deviceType =
    {
        bthome:  'BTHome Device',
        miscale: 'Xiaomi Smart Scale'
    };

    constructor(controller, instance)
    {
        super(controller, 'ble', instance);
        this.intervals.push(setInterval(function() { this.updateLastSeen(); }.bind(this), 100));
    }

    updatePage()
    {
        document.querySelector('#permitJoin i').className = 'mdi-power-standby ' + (this.permitJoin ? 'warning' : 'shade');
        document.querySelector('#serviceVersion').innerHTML = this.version ? 'BLE ' + this.version : '<i>unknown</i>';
        document.querySelector('.itemList .blacklist')?.style.setProperty('display', this.blacklist ? 'inline' : 'none');
    }

    updateLastSeen()
    {
        if (this.controller.service != this.service)
            return;

        Object.keys(this.devices).forEach(id =>
        {
            let cell = document.querySelector('tr[data-device="' + this.service + '/' + id + '"] .lastSeen');
            let value = timeInterval(Date.now() / 1000 - this.devices[id].lastSeen);

            if (!cell || cell.innerHTML == value)
                return;

            cell.dataset.value = this.devices[id].lastSeen;
            cell.innerHTML = value;
        });
    }

    parseMessage(list, message)
    {
        switch (list[0])
        {
            case 'status':
            {
                let check = Object.keys(this.devices).length ? false : true;

                this.permitJoin = message.permitJoin;
                this.names = message.names;
                this.version = message.version;
                this.blacklist = message.blacklist;

                message.devices.forEach(device =>
                {
                    device.id = device.address;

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

                Object.keys(this.devices).filter(id => !message.devices.filter(device => device.address == id).length).forEach(id =>
                {
                    delete this.devices[id];
                    check = true;
                });

                if (this.controller.service == this.service)
                {
                    if (check)
                        this.controller.showPage(this.controller.page);

                    this.updateBlacklist();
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

    parseValue(data, key, summary)
    {
        let value = data[key];
        return key != 'type' ? super.parseValue(data, key, summary) : this.deviceType[value] ?? '<span class="shade">' + value + '</span>';
    }

    showPage(data)
    {
        let menu = document.querySelector('.menu');
        let list = data ? data.split(/=(.*)/) : new Array();
        let device;

        menu.innerHTML  = '<span id="list"><i class="mdi-menu"></i> List</span>';
        menu.innerHTML += '<span id="permitJoin"><i class="mdi-power-standby"></i> Permit Join</span>';

        menu.querySelector('#list').addEventListener('click', function() { this.controller.showPage(this.service); }.bind(this));
        menu.querySelector('#permitJoin').addEventListener('click', function() { menu.querySelector('#permitJoin i').className = 'mdi-power-standby'; this.serviceCommand({action: 'togglePermitJoin'}); }.bind(this));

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

        loadHTML('html/ble/deviceList.html', this, this.content, function()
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

                            cell.textContent = device.info.name;
                            cell.colSpan = 2;

                            if (device.info.note)
                                row.title = device.info.note;

                            break;

                        case 1: cell.innerHTML = this.parseValue(device.info, 'type'); cell.classList.add('mobileHidden'); break;
                        case 2: cell.innerHTML = this.parseValue(device.info, 'discovery'); cell.classList.add('center', 'mobileHidden'); break;
                        case 3: cell.innerHTML = this.parseValue(device.info, 'cloud'); cell.classList.add('center', 'mobileHidden'); break;
                        case 4: cell.innerHTML = empty; cell.classList.add('lastSeen', 'right'); break;
                        case 5: cell.innerHTML = device.info.address; cell.style.display = 'none'; break;
                    }
                }
            });

            table.querySelectorAll('th.sort').forEach(cell => cell.addEventListener('click', function() { let once = cell.classList.contains('once'); sortTable(table, this.dataset.index, true, once); if (!once) localStorage.setItem('homedBLESort', this.dataset.index); }) );
            sortTable(table, localStorage.getItem('homedBLESort') ?? 0);
            addTableSearch(table, 'devices', 'device', [0, 1, 5]);

            this.content.querySelector('.blacklist').addEventListener('click', function() { this.showBlacklist(); }.bind(this));
            this.updatePage();
        });
    }

    showDeviceEdit(device)
    {
        loadHTML('html/ble/deviceEdit.html', this, modal.querySelector('.data'), function()
        {
            modal.querySelector('.name').textContent = device.info.name;
            modal.querySelector('input[name="name"]').placeholder = device.info.address;
            modal.querySelector('input[name="name"]').value = device.info.name != device.info.address ? device.info.name : '';
            modal.querySelector('textarea[name="note"]').value = device.info.note ?? '';
            modal.querySelector('input[name="discovery"]').checked = device.info.discovery;
            modal.querySelector('input[name="cloud"]').checked = device.info.cloud;
            modal.querySelector('input[name="active"]').checked = device.info.active;
            modal.querySelector('.save').addEventListener('click', function() { this.serviceCommand({...{action: 'updateDevice', device: device.id}, ...formData(modal.querySelector('form'))}); }.bind(this));
            modal.querySelector('.cancel').addEventListener('click', function() { showModal(false); });
            showModal(true, 'input[name="name"]');
        });
    }
}
