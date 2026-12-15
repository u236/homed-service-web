class Camera
{
    intervals = [setInterval(function() { this.updateStreams(); }.bind(this), 1000)];
    content = document.querySelector('.content .container');

    status = new Object();
    connections = new Array();

    constructor(controller)
    {
        this.controller = controller;
    }

    updatePage()
    {
        document.querySelector('#serviceVersion').innerHTML = 'Camera ' + this.status.version;
    }

    updateStreams()
    {
        this.connections.forEach(connection => { connection.getStats().then(stats => { stats.forEach(item =>
        {
            let video = connection.video;

            if (item.type != 'inbound-rtp')
                return;

            if (video.paused && document.fullscreenElement != video && !video.webkitDisplayingFullscreen)
                video.play();

            video.alert.style.display = video.frames == item.framesDecoded ? 'block' : 'none';
            video.frames = item.framesDecoded;

        }); }); });
    }

    parseData(message)
    {
        let video;

        if (!message.id.startsWith('stream'))
            return;

        video = document.querySelector('video#' + message.id);

        if (!video)
            return;

        if (message.sdp)
        {
            video.connection.setRemoteDescription({type: 'answer', sdp: message.sdp});
            return;
        }

        console.log('stream request failed: ' + message.error);
        this.stop(video.connection);
    }

    parseMessage(list, message)
    {
        switch (list[0])
        {
            case 'status':
            {
                this.status = message;

                if (this.controller.service == 'camera' && !document.fullscreenElement)
                {
                    this.controller.showPage(this.controller.page);
                    this.updatePage();
                }

                this.ready = true;
                break;
            }

            case 'event':
            {
                let html = 'Device <b>' + message.device + '</b> ';

                if (this.controller.service != 'camera')
                    break;

                switch (message.event)
                {
                    case 'nameDuplicate':  this.controller.showToast(html + 'new name is already in use', 'error'); break;
                    case 'incompleteData': this.controller.showToast(html + 'data is incomplete', 'error'); break;
                    case 'missingStream':  this.controller.showToast(html + 'stream not found', 'error'); break;
                    case 'removed':        this.controller.showToast(html + 'removed', 'warning'); break;

                    case 'added':
                        this.controller.showToast(html + 'successfully added');
                        this.controller.clearPage();
                        break;

                    case 'updated':
                        this.controller.showToast(html + 'successfully updated');
                        showModal(false);
                        break;
                }

                break;
            }
        }
    }

    findDevice(id)
    {
        return this.status.devices?.find(device => device.id == id);
    }

    addVideo(element)
    {
        let video = document.createElement('video');
        let alert = document.createElement('i');

        video.autoplay = true;
        video.muted = true;
        video.playsInline = true;
        video.alert = alert;

        alert.classList.add('mdi-video-off', 'streamAlert');
        alert.style.display = 'none';

        element.append(video);
        element.append(alert);

        return video;
    }

    addItem(element, device, subStream)
    {
        let title = document.createElement('span');
        let item = document.createElement('div');
        let video = this.addVideo(item);

        title.innerHTML = '<span class="mdi-video exposeIcon"></span>' + device.name + (device.hide ? '<i class="mdi-eye-off hideIcon"></i>' : '');
        title.classList.add('title');

        item.classList.add('cameraItem');
        item.append(title);

        element.append(item);
        this.play(video, device.id, subStream);

        return item;
    }

    play(video, id, subStream = false)
    {
        let device = this.findDevice(id);
        let connection;

        if (!device)
            return;

        connection = new RTCPeerConnection({iceServers: new Array()});
        connection.addTransceiver('video', {direction: 'recvonly'});
        connection.ontrack = function(event) { video.srcObject = event.streams[0]; };
        connection.oniceconnectionstatechange = function() { if (['disconnected', 'failed'].includes(connection.iceConnectionState)) { this.stop(connection); this.play(video, id, subStream); } }.bind(this);

        connection.createOffer().then(offer => connection.setLocalDescription(offer)).then(function()
        {
            let deadline = Date.now() + 5000;

            function wait(resolve)
            {
                if (deadline > Date.now() && connection.iceGatheringState != 'complete')
                {
                    setTimeout(wait.bind(this, resolve), 50);
                    return;
                }

                resolve();
            }

            new Promise(wait.bind(this)).then(function() { this.controller.socket.publish('command/camera', {action: 'getStream', id: video.id, device: id, subStream: subStream && device.subStream ? true : false, sdp: connection.localDescription.sdp}); }.bind(this));

        }.bind(this));

        connection.video = video;

        video.connection = connection;
        video.id = 'stream-' + randomString(8);

        this.connections.push(connection);
    }

    stop(connection)
    {
        if (connection)
        {
            let index = this.connections.indexOf(connection);

            if (index >= 0)
                this.connections.splice(index, 1);

            connection.close();
            return;
        }

        this.connections.forEach(item => item.close());
        this.connections = new Array();
    }

    showPage(data)
    {
        let menu = document.querySelector('.menu');
        let list = data ? data.split(/=(.*)/) : new Array();
        let device;

        menu.innerHTML  = '<span id="list"><i class="mdi-menu"></i> List</span>';
        menu.innerHTML += '<span id="sort"><i class="mdi-swap-horizontal-bold"></i> Sort</span>';
        menu.innerHTML += '<span id="add"><i class="mdi-plus"></i> Add</span>';
        menu.innerHTML += '<span id="wall"><i class="mdi-fullscreen"></i> Wall</span>';

        menu.querySelector('#list').addEventListener('click', function() { this.controller.showPage('camera'); }.bind(this));

        menu.querySelector('#sort').style.display = this.status.devices?.length > 1 ? 'inline-block' : 'none';
        menu.querySelector('#sort').addEventListener('click', function() { this.showDeviceSort(); }.bind(this));

        menu.querySelector('#add').addEventListener('click', function() { this.showDeviceEdit(); }.bind(this));

        if (document.fullscreenEnabled)
            menu.querySelector('#wall').addEventListener('click', function() { this.showWall(); }.bind(this));
        else
            menu.querySelector('#wall').remove();

        if (!this.status.version)
            return;

        if (list[0] == 'device')
            device = this.findDevice(list[1]);

        if (device)
            this.showDeviceInfo(device);
        else
            this.showDeviceList();

        this.updatePage();
    }

    showDeviceList()
    {
        this.controller.setPage('camera');
        this.stop();

        if (!this.status.devices?.length)
        {
            this.content.innerHTML = '<div class="emptyList">camera devices list is empty</div>';
            return;
        }

        loadHTML('html/camera/deviceList.html', this, this.content, function()
        {
            let element = this.content.querySelector('.cameraList');
            this.status.devices.forEach(device => { this.addItem(element, device, true).addEventListener('click', function() { this.controller.showPage('camera?device=' + device.id); }.bind(this)); });

        }.bind(this));
    }

    showDeviceSort()
    {
        let list = this.status.devices.slice();

        let showTable = function(table)
        {
            table.innerHTML = null;

            list.forEach((device, index) =>
            {
                let row = table.insertRow();

                row.drag = {type: 'device', list: list, index: index, level: 0};

                for (let i = 0; i < 2; i++)
                {
                    let cell = row.insertCell();

                    switch (i)
                    {
                        case 0: cell.textContent = device.name; break;

                        case 1:

                            if (list.length < 2)
                            {
                                cell.innerHTML = empty;
                                cell.classList.add('empty');
                                break;
                            }

                            addDrag(cell, function() { showTable(table); });
                            break;
                    }
                }
            });
        };

        loadHTML('html/camera/deviceSort.html', this, modal.querySelector('.data'), function()
        {
            modal.querySelector('.save').addEventListener('click', function() { this.controller.socket.publish('command/camera', {action: 'updateOrder', order: list.map(device => device.id)}); showModal(false); }.bind(this));
            modal.querySelector('.cancel').addEventListener('click', function() { showModal(false); });
            showTable(modal.querySelector('table.devices'));
            showModal(true);
        });
    }

    showWall()
    {
        let list = this.status.devices?.filter(device => !device.hide);
        let element;

        if (!list?.length)
        {
            this.controller.showToast('No cameras to show in wall mode', 'warning', 1000);
            return;
        }

        element = document.createElement('div');
        element.classList.add('cameraWall');

        element.addEventListener('fullscreenchange', function()
        {
            let columns = 1;
            let width = 0;

            if (!document.fullscreenElement)
            {
                element.remove();
                this.controller.showPage(this.controller.page);
                return;
            }

            for (let i = 1; i <= list.length; i++)
            {
                let rows = Math.ceil(list.length / i);
                let size = Math.min((screen.width - (i + 1) * 10) / i, (screen.height - (rows + 1) * 10) / rows * 16 / 9);

                if (size <= width)
                    continue;

                columns = i;
                width = size;
            }

            element.style.gridTemplateColumns = 'repeat(' + columns + ', ' + Math.floor(width) + 'px)';

            this.stop();
            list.forEach(device => { this.addItem(element, device); });

        }.bind(this));

        document.body.append(element);
        element.requestFullscreen().catch(function() { element.remove(); });
    }

    showDeviceInfo(device)
    {
        this.stop();

        loadHTML('html/camera/deviceInfo.html', this, this.content, function()
        {
            let list = device.frame ? device.frame.split('|').map(item => item.trim()) : new Array();
            let video = this.addVideo(this.content.querySelector('.cameraView'));

            this.content.querySelector('.name').textContent = device.name;
            this.content.querySelector('.id').textContent = device.id;
            this.content.querySelector('.mainStream').textContent = device.mainStream;
            this.content.querySelector('.subStream').innerHTML = device.subStream ?? '<i class="mdi-close-circle shade"></i>';
            this.content.querySelector('.frame').innerHTML = list.length ? '<a href="' + list[0] + '" target="_blank">' + list[0] + '</a>' + (list[1] ? ' <span class="shade">| ' + list[1] + '</span>' : '') : '<i class="mdi-close-circle shade"></i>';
            this.content.querySelector('.preload').innerHTML = '<i class="mdi-' + (device.preload ? 'check-circle success' : 'close-circle shade') + '"></i>';
            this.content.querySelector('.hide').innerHTML = '<i class="mdi-' + (device.hide ? 'check-circle success' : 'close-circle shade') + '"></i>';

            this.content.querySelector('.edit').addEventListener('click', function() { this.showDeviceEdit(device); }.bind(this));
            this.content.querySelector('.remove').addEventListener('click', function() { this.showDeviceRemove(device); }.bind(this));

            handleArrowButtons(this.content, this.status.devices.map(item => item.id), this.status.devices.indexOf(device), function(id) { this.controller.showPage('camera?device=' + id); }.bind(this));

            video.addEventListener('click', function() { this.requestFullscreen ? this.requestFullscreen().catch(function() {}) : this.webkitEnterFullscreen(); });
            this.play(video, device.id);

        }.bind(this));
    }

    showDeviceEdit(device)
    {
        let add = false;

        if (!device)
        {
            device = {id: randomString(10), name: 'Camera ' + (this.status.devices ? this.status.devices.length + 1 : 1)};
            add = true;
        }

        loadHTML('html/camera/deviceEdit.html', this, modal.querySelector('.data'), function()
        {
            modal.querySelector('.name').textContent = device.name;
            modal.querySelector('input[name="name"]').value = device.name;
            modal.querySelector('input[name="mainStream"]').value = device.mainStream ?? '';
            modal.querySelector('input[name="subStream"]').value = device.subStream ?? '';
            modal.querySelector('input[name="frame"]').value = device.frame ?? '';
            modal.querySelector('input[name="preload"]').checked = device.preload ?? false;
            modal.querySelector('input[name="hide"]').checked = device.hide ?? false;

            modal.querySelector('.save').addEventListener('click', function()
            {
                this.controller.setPage('camera?device=' + device.id);
                this.controller.socket.publish('command/camera', {action: 'updateDevice', device: add ? null : device.id, data: {id: device.id, ...formData(modal.querySelector('form'))}});

            }.bind(this));

            modal.querySelector('.cancel').addEventListener('click', function() { showModal(false); });
            showModal(true, 'input[name="name"]');
        });
    }

    showDeviceRemove(device)
    {
        loadHTML('html/camera/deviceRemove.html', this, modal.querySelector('.data'), function()
        {
            modal.querySelector('.name').textContent = device.name;
            modal.querySelector('.remove').addEventListener('click', function() { this.controller.socket.publish('command/camera', {action: 'removeDevice', device: device.id}); this.controller.clearPage(); }.bind(this));
            modal.querySelector('.cancel').addEventListener('click', function() { showModal(false); });
            showModal(true);
        });
    }
}
