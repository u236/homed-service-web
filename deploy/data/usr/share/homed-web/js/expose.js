let colorPicker;

const defaultIcons =
{
    // expose type
    binary:           'radiobox-marked',
    button:           'button-pointer',
    number:           'numeric',
    select:           'cog',
    sensor:           'eye-outline',
    toggle:           'toggle-switch-outline',

    // special exposes
    color:            'palette',
    colorMode:        'palette-outline',
    colorTemperature: 'invert-colors',
    cover:            'window-shutter',
    fanMode:          'fan',
    heatMode:         'fire',
    level:            'brightness-6',
    light:            'lightbulb',
    lock:             'lock',
    media:            'television',
    operationMode:    'tune-variant',
    outlet:           'power-plug',
    position:         'arrow-up-down',
    running:          'fire',
    swingMode:        'weather-windy',
    switch:           'lightbulb',
    systemMode:       'knob',
    thermostat:       'heat-wave',
    valve:            'pipe-valve',

    // common exposes
    battery:          'battery-charging',
    batteryLow:       'battery-low',
    co2:              'molecule-co2',
    contact:          'door',
    current:          'current-ac',
    eco2:             'molecule-co2',
    energy:           'lightning-bolt',
    flow:             'waves-arrow-right',
    formaldehyde:     'molecule',
    frequency:        'sine-wave',
    gas:              'gas-cylinder',
    humidity:         'water-percent',
    illuminance:      'brightness-5',
    linkQuality:      'signal',
    moisture:         'water',
    motion:           'motion-sensor',
    occupancy:        'home',
    power:            'flash',
    powerFactor:      'angle-acute',
    pressure:         'gauge',
    rssi:             'signal',
    smoke:            'smoke-detector',
    tamper:           'shield-alert',
    targetDistance:   'arrow-left-right',
    temperature:      'thermometer',
    vibration:        'vibrate',
    voc:              'molecule',
    voltage:          'sine-wave',
    volume:           'counter',
    waterLeak:        'water',
    weight:           'scale-bathroom'
};

const coverIcons =
{
    awning:           {cover: 'awning-outline',        position: 'arrow-left-right'},
    blind:            {cover: 'blinds',                position: 'arrow-up-down'},
    curtain:          {cover: 'curtains',              position: 'arrow-left-right'},
    garage:           {cover: 'garage',                position: 'arrow-up-down'},
    gate:             {cover: 'gate',                  position: 'arrow-left-right'},
    screen:           {cover: 'projector-screen',      position: 'arrow-up-down'},
    shutter:          {cover: 'window-shutter',        position: 'arrow-up-down'},
    window:           {cover: 'window-closed-variant', position: 'arrow-up-down'}
};

const abbreviations =
{
    co2:              'CO2',
    cpu:              'CPU',
    dhcp:             'DHCP',
    ec:               'EC',
    eco2:             'eCO2',
    id:               'ID',
    ir:               'IR',
    pm:               'PM',
    pm1:              'PM1',
    pm4:              'PM4',
    pm10:             'PM10',
    pm25:             'PM2.5',
    rssi:             'RSSI',
    sg:               'SG',
    tds:              'TDS',
    uv:               'UV',
    voc:              'VOC'
};

function itemProperty(endpoint, itemName)
{
    let meta = exposeMeta(itemName);
    let list = ['light', 'lock', 'switch'];
    return endpoint + '/' + (list.includes(meta.name) ? itemName.replace(meta.name, 'status') : itemName);
}

function iconList()
{
    let list = new Object();

    Array.from(document.styleSheets).filter(sheet => sheet.href?.endsWith('css/mdi.css')).forEach(sheet => { Array.from(sheet.cssRules).forEach(rule =>
    {
        let icon = rule.selectorText?.match(/^\.mdi-([a-z0-9-]+)::?before$/)?.[1];

        if (!icon)
            return;

        list['<i class="mdi-' + icon + '"></i>mdi:' + icon] = 'mdi:' + icon;

    }); });

    return list;
}

function iconName(device, endpoint, itemName, icons = true)
{
    let meta = exposeMeta(itemName);
    let endpointId = endpoint.split('/')[2] ?? 'common';
    let options = device.options(endpointId);
    let option = options[itemName] ?? options[meta.name] ?? new Object();
    let propertyIcon = controller.propertyIcon(itemProperty(endpoint, itemName));

    if (icons && propertyIcon)
        return propertyIcon.replace(/^mdi:/, '');

    if (option.icon)
        return option.icon.replace(/^mdi:/, '');

    if (typeof(option) == 'string' && defaultIcons[option])
        return defaultIcons[option];

    if (meta.name == 'status')
    {
        let list = ['light', 'lock', 'media', 'switch'];

        for (let i = 0; i < list.length; i++)
        {
            let name = meta.id ? list[i] + '_' + meta.id : list[i];

            if (!device.items(endpointId).includes(name))
                continue;

            return options[name]?.icon ? options[name].icon.replace(/^mdi:/, '') : defaultIcons[typeof(options[name]) == 'string' ? options[name] : list[i]];
        }
    }

    if (['cover', 'position'].includes(meta.name))
    {
        let name = meta.id ? 'cover_' + meta.id : 'cover';

        if (device.items(endpointId).includes(name))
            return (coverIcons[options[name]] ?? coverIcons.curtain)[meta.name];
    }

    if (defaultIcons[meta.name])
        return defaultIcons[meta.name];

    if (meta.name.startsWith('schedule'))
        return 'calendar-week';

    if (meta.name.match(/(start|end)$/i))
        return 'clock-outline';

    if (meta.name.match(/temperature$/i))
        return defaultIcons.temperature;

    if (meta.name.match(/power$/i))
        return defaultIcons.power;

    if (meta.name.match(/energy/i))
        return defaultIcons.energy;

    return defaultIcons[option.type] ?? defaultIcons.sensor;
}

function temperatureToColor(value)
{
    let color = new Array();
    let k = 10000 / value;

    color.push(Math.round((k > 66 ? 1.292936 * Math.pow(k - 60, -0.133205) : 1) * 255));
    color.push(Math.round((k > 66 ? 1.129891 * Math.pow(k - 60, -0.075515) : 0.390082 * Math.log(k) - 0.631841) * 255));
    color.push(Math.round((k < 66 ? 0.543207 * Math.log(k - 10) -1.1962540 : 1) * 255));

    return color;
}

function exposeMeta(expose)
{
    let list = expose.split('_');
    let meta = {name: list[0]};

    if (!isNaN(list[1]))
        meta.id = list[1];

    return meta;
}

function exposeIcon(device, endpoint, itemName)
{
    return '<span class="mdi-' + iconName(device, endpoint, itemName) + ' exposeIcon"></span>';
}

function exposeTitle(device, endpoint, itemName, names = true)
{
    let meta = exposeMeta(itemName);
    let list = ['switch', 'lock'];
    let endpointId = endpoint.split('/')[2] ?? 'common';
    let endpointName = device.options(endpointId).name;
    let propertyName = controller.propertyName(itemProperty(endpoint, itemName));
    let title;

    if (names && propertyName)
        return propertyName;

    if (meta.name == 'status')
        list.forEach(item => { if (device.items(endpointId).includes(itemName.replace('status', item))) title = device.options(endpointId)[itemName.replace('status', item)]?.title; });
    else
        title = device.options(endpointId)[itemName]?.title;

    if (!title || ['light', 'cover', 'thermostat'].includes(meta.name))
    {
        let list = meta.name.replace(/([A-Z])/g, ' $1').toLowerCase().split(' ');

        for (let i = 0; i < list.length; i++)
        {
            if (abbreviations[list[i]])
            {
                list[i] = abbreviations[list[i]];
                continue;
            }

            if (list[i].match(/^[pt][0-9]+$/))
            {
                list[i] = list[i].toUpperCase();
                continue;
            }

            if (i)
                continue;

            list[i] = list[i].charAt(0).toUpperCase() + list[i].slice(1);
        }

        title = list.join(' ');
    }

    if (meta.id)
        title += ' ' + meta.id;

    return !isNaN(endpointId) ? (endpointName ? endpointName + ' ' + title : title + ' ' + endpointId) : title;
}

function exposeProperties(expose, options)
{
    let meta = exposeMeta(expose);
    let list = new Array();

    switch (meta.name)
    {
        case 'cover':
            list = ['cover', 'position'];
            break;

        case 'light':
        case 'media':
        {
            let controls = options[meta.id ? meta.name + '_' + meta.id : meta.name];
            list = ['status'].concat(Array.isArray(controls) ? controls : new Array());
            break;
        }

        case 'lock':
        case 'switch':
            list = ['status'];
            break;

        case 'thermostat':
        {
            let controls = ['targetTemperature', 'systemMode', 'operationMode', 'fanMode', 'swingMode', 'heatMode'];
            controls.forEach(item => { if (options[meta.id ? item + '_' + meta.id : item]) list.push(item); });
            list = list.concat(options[meta.id ? 'runningStatus_' + meta.id : 'runningStatus'] ? ['temperature', 'running'] : ['temperature']);
            break;
        }

        case 'thermostatProgram':
        {
            let option = options.targetTemperature ?? new Object();

            if (isNaN(option.min) || isNaN(option.max))
                break;

            switch (options.thermostatProgram)
            {
                case 'aqara':
                {
                    let types = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

                    for (let i = 0; i < types.length; i++)
                    {
                        list.push('schedule' + types[i]);
                        options['schedule' + types[i]] = {type: 'toggle'};
                    }

                    for (let i = 0; i < 4; i++)
                    {
                        let item = 'scheduleP' + parseInt(i + 1);
                        list.push(item + 'Start');
                        list.push(item + 'Temperature');
                        options[item + 'Temperature'] = option;
                    }

                    break;
                }

                case 'daily':
                {
                    let types = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
                    let count = options.programTransitions ?? 4;

                    for (let i = 0; i < count * 7; i++)
                    {
                        let item = types[parseInt(i / count)] + 'P' + parseInt(i % count + 1);

                        if (options.programType != 2)
                        {
                            list.push(item + 'Start');
                            list.push(item + 'Temperature');
                        }
                        else
                        {
                            list.push(item + 'Temperature');
                            list.push(item + 'End');
                        }

                        options[item + 'Temperature'] = option;
                    }

                    break;
                }

                case 'moes':
                {
                    let types = ['weekday', 'saturday', 'sunday'];

                    for (let i = 0; i < 12; i++)
                    {
                        let item = types[parseInt(i / 4)] + 'P' + parseInt(i % 4 + 1);
                        list.push(item + 'Start');
                        list.push(item + 'Temperature');
                        options[item + 'Temperature'] = option;
                    }

                    break;
                }

                default:
                {
                    let types = ['weekday', 'holiday'];

                    for (let i = 0; i < 12; i++)
                    {
                        let item = types[parseInt(i / 6)] + 'P' + parseInt(i % 6 + 1);
                        list.push(item + 'Start');
                        list.push(item + 'Temperature');
                        options[item + 'Temperature'] = option;
                    }

                    break;
                }
            }

            break;
        }

        default:
            list.push(meta.name);
            break;
    }

    if (meta.id)
        list.forEach((item, index) => { list[index] = item + '_' + meta.id; });

    return list;
}

function addExpose(table, device, endpointId, expose, names = true)
{
    let name = expose.split('_')[0];
    let options = device.options(endpointId);
    let properties = device.properties(endpointId);

    if (device.items(endpointId).includes(expose.replace(name, 'thermostat')) && ['fanMode', 'swingMode', 'heatMode'].includes(name))
        return;

    exposeProperties(expose, options).forEach(property =>
    {
        let meta = exposeMeta(property);
        let recorder = controller.services.recorder;
        let group = endpointId != 'common' && meta.id ? endpointId + '/' + meta.id : meta.id ?? endpointId;
        let previous = table.rows[table.rows.length - 1];
        let single = previous?.dataset.group != table.rows[table.rows.length - 2]?.dataset.group;
        let last = previous?.dataset.expose;
        let edge = (names && previous && previous.dataset.group != group && !single) || (last != expose && (last == 'thermostatProgram' || expose == 'thermostatProgram')) ? true : false;
        let endpoint = device.service.split('/')[0] + '/' + device.id;
        let option = options[property] ?? options[meta.name] ?? new Object();
        let row = table.insertRow();
        let labelCell = row.insertCell();
        let valueCell = row.insertCell();
        let controlCell;

        if (endpointId != 'common')
            endpoint += '/' + endpointId;

        if (names && previous?.dataset.group == group && single && previous.rowIndex)
            previous.querySelectorAll('td').forEach(item => item.classList.add('edge'));

        row.dataset.device = device.service + '/' + device.id;
        row.dataset.endpointId = endpointId;
        row.dataset.expose = expose;
        row.dataset.group = group;

        labelCell.innerHTML = exposeIcon(device, endpoint, property) + '<span class="name">' + exposeTitle(device, endpoint, property) + '</span>';
        labelCell.classList.add('label');

        valueCell.dataset.property = property;
        valueCell.innerHTML = empty;
        valueCell.classList.add('value');

        if (recorder)
        {
            let check = false;
            let element;

            labelCell.innerHTML += ' <i class="mdi-chart-line-variant shade"></i>';
            element = labelCell.querySelector('i');

            recorder.status.items?.filter(data => data.endpoint == endpoint && data.property == property).forEach(data =>
            {
                element.addEventListener('click', function() { controller.showPage('recorder?item=' + data.endpoint + '/' + data.property); showModal(false); });
                check = true;
            });

            if (!check)
            {
                element.classList.add('invisible');
                element.addEventListener('click', function() { recorder.showItemEdit(true, {endpoint: endpoint, property: property}); });
            }
        }

        if (names)
        {
            labelCell.querySelector('.name').addEventListener('click', function()
            {
                loadHTML('html/common/customize.html', this, modal.querySelector('.data'), function()
                {
                    let title = exposeTitle(device, endpoint, property, false);
                    let item = itemProperty(endpoint, property);
                    let icon = controller.propertyIcon(item);
                    let icons = iconList();

                    function showIcon()
                    {
                        let value = (icon ?? iconName(device, endpoint, property, false)).replace(/^mdi:/, '');
                        modal.querySelector('.icon').innerHTML = '<i class="mdi-' + value + '"></i>' + (icon ? 'mdi:' + value : '<span class="shade">mdi:' + value + ' [default]</span>');
                        modal.querySelector('.restore').style.display = icon ? 'table-cell' : 'none';
                    }

                    modal.querySelector('.name').innerHTML = device.info.name + ' <i class="mdi-arrow-right"></i> ' + title;
                    modal.querySelector('input[name="name"]').placeholder = title;
                    modal.querySelector('input[name="name"]').value = controller.propertyName(item) ?? '';
                    modal.querySelector('.restore').addEventListener('click', function() { icon = null; showIcon(); });

                    addDropdown(modal.querySelector('.dropdown'), Object.keys(icons), function(key)
                    {
                        icon = icons[key];
                        showIcon();
                    });

                    modal.querySelector('.save').addEventListener('click', function()
                    {
                        controller.setPropertyIcon(item, icon);
                        controller.setPropertyName(item, modal.querySelector('input[name="name"]').value.trim());
                        labelCell.querySelector('.exposeIcon').className = 'mdi-' + iconName(device, endpoint, property) + ' exposeIcon';
                        labelCell.querySelector('.name').textContent = exposeTitle(device, endpoint, property);
                        showModal(false);
                    });

                    modal.querySelector('.cancel').addEventListener('click', function() { showModal(false); });
                    showModal(true, 'input[name="name"]');
                    showIcon();
                });
            });
        }

        if (property != 'irCode')
        {
            controlCell = row.insertCell();
            controlCell.classList.add('control');
        }

        switch (meta.name)
        {
            case 'color':
                colorPicker = new iro.ColorPicker(controlCell, {layout: [{component: iro.ui.Wheel}], width: 150});
                colorPicker.on('input:end', function() { deviceCommand(device, endpointId, {[property]: [colorPicker.color.rgb.r, colorPicker.color.rgb.g, colorPicker.color.rgb.b]}); });
                break;

            case 'colorTemperature':
            {
                let min = option.min ?? 153;
                let max = option.max ?? 500;
                valueCell.dataset.type = 'number';
                controlCell.innerHTML = '<input type="range" min="' + min + '" max="' + max + '" step="' + (option.step ?? 1) + '" class="colorTemperature">';
                controlCell.querySelector('input').style.background = 'linear-gradient(to right, rgb(' + temperatureToColor(min).join(', ') + '), rgb(' + temperatureToColor(max).join(', ') + '))';
                controlCell.querySelector('input').addEventListener('input', function() { valueCell.innerHTML = '<span' + (valueCell.dataset.value != this.value ? ' class="shade"' : '') + '>' + this.value + '</span>'; });
                controlCell.querySelector('input').addEventListener('change', function() { if (valueCell.dataset.value != this.value) deviceCommand(device, endpointId, {[property]: parseInt(this.value)}); });
                break;
            }

            case 'cover':
                controlCell.innerHTML = '<span>open</span>/<span>stop</span>/<span>close</span>';
                controlCell.querySelectorAll('span').forEach(item => item.addEventListener('click', function() { valueCell.innerHTML = '<span class="shade">' + item.innerHTML + '</span>'; deviceCommand(device, endpointId, {[property]: item.innerHTML}); }) );
                break;

            case 'irCode':
                valueCell.innerHTML = '<textarea></textarea><div class="buttons"><button class="learn">Learn</button><button class="send">Send</button></div>';
                valueCell.colSpan = 2;
                valueCell.querySelector('.learn').addEventListener('click', function() { valueCell.querySelector('textarea').value = null; valueCell.dataset.mode = 'learn'; deviceCommand(device, endpointId, {learn: true}); });
                valueCell.querySelector('.send').addEventListener('click', function() { valueCell.dataset.mode = 'send'; deviceCommand(device, endpointId, {irCode: valueCell.querySelector('textarea').value.trim()}); });
                break;

            case 'level':
            case 'position':
                valueCell.dataset.unit = '%';

                if (option.type == 'sensor')
                    break;

                valueCell.dataset.type = 'number';
                controlCell.innerHTML = '<input type="range" min="0" max="100" class="' + property + '">';
                controlCell.querySelector('input').addEventListener('input', function() { valueCell.innerHTML = '<span' + (valueCell.dataset.value != this.value ? ' class="shade"' : '') + '>' + this.value + ' %</span>'; });
                controlCell.querySelector('input').addEventListener('change', function() { if (valueCell.dataset.value != this.value) deviceCommand(device, endpointId, {[property]: meta.name == 'level' ? Math.round(this.value * 2.55) : parseInt(this.value)}); });
                break;

            case 'status':
                valueCell.dataset.type = 'action';
                controlCell.innerHTML = '<span>on</span>/<span>off</span>/<span>toggle</span>';
                controlCell.querySelectorAll('span').forEach(item => item.addEventListener('click', function() { deviceCommand(device, endpointId, {[property]: item.innerHTML}); }) );
                break;

            default:
            {
                if (property.endsWith('P1Start') || (options.programType == 2 && property.endsWith('P1Temperature')))
                    edge = true;

                switch (option.type)
                {
                    case 'binary':
                        valueCell.dataset.type = 'binary';
                        break;

                    case 'button':
                        controlCell.innerHTML = '<span>trigger</span>';
                        controlCell.querySelector('span').addEventListener('click', function() { valueCell.innerHTML = '<span class="shade">triggered</span>'; deviceCommand(device, endpointId, {[property]: true}); });
                        break;

                    case 'number':

                        if (isNaN(option.min) || isNaN(option.max))
                            break;

                        valueCell.dataset.type = 'number';

                        if (option.unit)
                            valueCell.dataset.unit = option.unit;

                        if ((option.max - option.min) / (option.step ?? 1) <= 1000 && !option.collapse)
                        {
                            controlCell.innerHTML = '<input type="range" min="' + option.min + '" max="' + option.max + '" step="' + (option.step ?? 1) + '">';
                            controlCell.querySelector('input').addEventListener('input', function() { valueCell.innerHTML = '<span' + (valueCell.dataset.value != this.value ? ' class="shade"' : '') + '>' + this.value + (option.unit ? ' ' + option.unit : '') + '</span>'; });
                            controlCell.querySelector('input').addEventListener('change', function() { if (valueCell.dataset.value != this.value) deviceCommand(device, endpointId, {[property]: parseFloat(this.value)}); });
                        }
                        else
                        {
                            controlCell.innerHTML = '<input type="number" min="' + option.min + '" max="' + option.max + '" step="' + (option.step ?? 1) + '" value="0"><button>Set</button>';
                            controlCell.querySelector('button').addEventListener('click', function() { let value = controlCell.querySelector('input[type="number"]').value; if (valueCell.dataset.value != value) { valueCell.innerHTML = '<span class="shade">' + value + (option.unit ? ' ' + option.unit : '') + '</span>'; deviceCommand(device, endpointId, {[property]: parseFloat(value)}); } });
                        }

                        break;

                    case 'select':
                    {
                        let items = Array.isArray(option.enum) ? option.enum : Object.values(option.enum);

                        if (!items.length)
                            break;

                        if (items.length <= 10 && !option.collapse)
                        {
                            items.forEach((item, index) => { controlCell.innerHTML += (index ? '/' : '') + '<span>' + item + '</span>'; });
                            controlCell.querySelectorAll('span').forEach(item => item.addEventListener('click', function() { if (valueCell.dataset.value != item.innerHTML) { valueCell.innerHTML = '<span class="shade">' + item.innerHTML + '</span>'; deviceCommand(device, endpointId, {[property]: item.innerHTML}); } }) );
                        }
                        else
                        {
                            let select = document.createElement('select');

                            valueCell.dataset.type = 'select';
                            controlCell.append(select);

                            items.forEach(item => { select.innerHTML += '<option>' + item + '</option>'; });
                            select.addEventListener('change', function() { if (valueCell.dataset.value != this.value) { valueCell.innerHTML = '<span class="shade">' + this.value + '</span>'; deviceCommand(device, endpointId, {[property]: this.value}); } });
                        }

                        break;
                    }

                    case 'sensor':

                        if (!isNaN(option.round))
                            valueCell.dataset.round = option.round;

                        if (option.unit)
                            valueCell.dataset.unit = option.unit;

                        break;

                    case 'time':
                        valueCell.dataset.type = 'time';
                        controlCell.innerHTML = '<input type="time" value="00:00"><button>Set</button>';
                        controlCell.querySelector('button').addEventListener('click', function() { let value = controlCell.querySelector('input[type="time"]').value; if (valueCell.dataset.value != value) { valueCell.innerHTML = '<span class="shade">' + value + '</span>'; deviceCommand(device, endpointId, {[property]: value}); } });
                        break;

                    case 'toggle':
                        controlCell.innerHTML = '<span>enable</span>/<span>disable</span>';
                        controlCell.querySelectorAll('span').forEach(item => item.addEventListener('click', function() { let value = item.innerHTML == 'enable' ? 'true' : 'false'; if (valueCell.dataset.value != value) { valueCell.innerHTML = '<span class="shade">' + value + '</span>'; deviceCommand(device, endpointId, {[property]: value == 'true'}); } }) );
                        break;

                    default:

                        if (property.match(/^[a-z]+P[0-9]+(Start|End)$/))
                        {
                            controlCell.innerHTML = '<input type="time" value="00:00" step="' + (options.programType != 2 ? 60 : 600) + '"><button>Set</button>';
                            controlCell.querySelector('button').addEventListener('click', function() { let value = controlCell.querySelector('input[type="time"]').value; let data = value.split(':'); if (valueCell.dataset.value != value) { valueCell.innerHTML = '<span class="shade">' + value + '</span>'; deviceCommand(device, endpointId, {[property.replace(options.programType != 2 ? 'Start' : 'End', 'Hour')]: parseInt(data[0]), [property.replace(options.programType != 2 ? 'Start' : 'End', 'Minute')]: parseInt(data[1])}); } });
                        }

                        break;
                }

                break;
            }
        }

        if (!edge)
            return;

        row.querySelectorAll('td').forEach(item => item.classList.add('edge'));
    });

    Object.keys(properties).forEach(property => { updateExpose(device, endpointId, property, properties[property]); });
}

function updateExpose(device, endpointId, property, data)
{
    document.querySelectorAll('tr[data-device="' + device.service + '/' + device.id + '"][data-endpoint-id="' + endpointId + '"]').forEach(row =>
    {
        let value = row.value ?? data;
        let cell;

        if (property.match(/^[a-z]+P[0-9]+(Hour|Minute)$/))
        {
            let item = property.replace('Hour', 'Start').replace('Minute', 'Start');

            cell = row.querySelector('td.value[data-property="' + item + '"]');

            if (!cell)
                cell = row.querySelector('td.value[data-property="' + item.replace('Start', 'End') + '"]');

            if (cell)
            {
                let input = row.querySelector('td.control input[type="time"]');
                let time;

                if (!input)
                    return;

                if (value < 10)
                    value = '0' + value;

                time = input.value.split(':');
                input.value = property.endsWith('Hour') ? value + ':' + time[1] : time[0] + ':' + value;

                cell.dataset.value = input.value;
                cell.textContent = input.value;
            }

            return;
        }

        if (property.split('_')[0] == 'running' && device.options(endpointId)[property.replace('running', 'runningStatus')])
        {
            cell = row.querySelector('[data-property="' + property.replace('running', 'runningStatus') + '"]');

            if (cell)
            {
                cell.innerHTML = '<i class="mdi-fire"></i>';
                cell.classList.remove('warning', 'shade');
                cell.classList.add(value ? 'warning' : 'shade');
            }
        }

        cell = row.querySelector('[data-property="' + property + '"]');

        if (cell)
        {
            let name = property.split('_')[0];

            switch (name)
            {
                case 'color':

                    if (value[0] + value[1] + value[2] >= 255)
                    {
                        colorPicker.color.rgb = {r: value[0], g: value[1], b: value[2]};
                        cell.innerHTML = '<div class="color" style="background-color: rgb(' + value[0] + ', ' + value[1] + ', ' + value[2] + ');"></div>';
                    }

                    break;

                case 'irCode':

                    if (cell.dataset.mode == 'learn')
                    {
                        cell.querySelector('textarea').value = value;
                        cell.dataset.mode = 'send';
                    }

                    break;

                case 'status':

                    if (value != undefined)
                        cell.innerHTML = '<i class="mdi-power-standby"></i>';

                    break;

                default:

                    if (['battery', 'batteryLow'].includes(name))
                        checkBattery(cell, value);

                    if (cell.dataset.type == 'binary' && typeof(value) == 'boolean')
                    {
                        cell.dataset.binary = value;

                        switch (name)
                        {
                            case 'gas':
                            case 'motion':
                            case 'smoke':
                            case 'vibration':
                                value = value ? 'detected' : 'clear'; break;

                            case 'batteryLow': value = value ? 'low' : 'normal'; break;
                            case 'contact':    value = value ? 'open' : 'closed'; break;
                            case 'occupancy':  value = value ? 'occupied' : 'clear'; break;
                            case 'tamper':     value = value ? 'on' : 'off'; break;
                            case 'waterLeak':  value = value ? 'wet' : 'dry'; break;
                        }
                    }

                    switch (cell.dataset.type)
                    {
                        case 'number':
                        case 'time':
                        {
                            let input = row.querySelector('td.control input');

                            if (name == 'level')
                                value = Math.round(value / 2.55);

                            if (input && cell.dataset.value != value)
                                input.value = value;

                            break;
                        }

                        case 'select': row.querySelector('td.control select').value = value; break;
                    }

                    if ((name == 'uptime' || device.options(endpointId)[property]?.title == 'Uptime') && ['s', 'sec'].includes(cell.dataset.unit) && typeof(value) == 'number')
                    {
                        cell.innerHTML = parseInt(value / 86400) + 'd ' + new Date(value * 1000).toISOString().slice(11, 19);
                        break;
                    }

                    if (typeof(value) == 'number' && cell.dataset.round)
                        value = parseFloat(value.toFixed(parseInt(cell.dataset.round)));

                    if (cell.dataset.value == value)
                        break;

                    cell.textContent = value + (cell.dataset.unit ? ' ' + cell.dataset.unit : '');
                    break;
            }

            cell.dataset.value = value;
        }
    });
}
