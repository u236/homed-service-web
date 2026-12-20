#include <unistd.h>
#include <QtEndian>
#include <QCryptographicHash>
#include <QDir>
#include <QMessageAuthenticationCode>
#include "controller.h"
#include "logger.h"

Controller::Controller(const QString &configFile) : HOMEd(SERVICE_VERSION, configFile), m_database(new Database(getConfig(), this)), m_tcpServer(new QTcpServer(this)), m_webSocket(new QWebSocketServer("HOMEd", QWebSocketServer::NonSecureMode, this)), m_timer(new QTimer(this)), m_commands(QMetaEnum::fromType <Command> ())
{
    QString username = getConfig()->value("server/username").toString(), password = getConfig()->value("server/password").toString();
    QFile file(getConfig()->fileName());
    bool check = false;

    m_frontend = getConfig()->value("server/frontend", basePath().append("share/homed-web")).toString();
    m_title = getConfig()->value("server/title", "HOMEd").toString();
    m_debug = getConfig()->value("server/debug", false).toBool();

    m_retained = {"device", "expose", "service", "status"};
    m_types = {"css", "js", "json", "png", "svg", "woff2"};

    connect(m_tcpServer, &QTcpServer::newConnection, this, &Controller::socketConnected);
    connect(m_webSocket, &QWebSocketServer::newConnection, this, &Controller::clientConnected);
    connect(m_timer, &QTimer::timeout, this, &Controller::pingClients);

    if (!m_tcpServer->listen(QHostAddress(getConfig()->value("server/address", "0.0.0.0").toString()), static_cast <quint16> (getConfig()->value("server/port", 8086).toInt())))
    {
        logWarning << "Failed to start server, error:" << m_tcpServer->errorString();
        return;
    }

    m_timer->start(10000);
    m_database->init();

    if (username.isEmpty() || password.isEmpty())
        return;

    for (auto it = m_database->users().begin(); it != m_database->users().end(); it++)
    {
        if (!it.value().privileged)
            continue;

        closeSessions(it.key());
        m_database->users().erase(it);
        break;
    }

    closeSessions(username);
    m_database->users().insert(username, {password, QString(), true});

    if (file.open(QFile::ReadWrite | QFile::Unbuffered))
    {
        QByteArray data = file.readAll();
        int start = data.indexOf("[server]"), end = data.indexOf("[mqtt]", start);

        if (end < 0)
            end = data.length();

        data.replace(start, end - start, QString(data.mid(start, end - start)).remove(QRegExp("\n\\s*(username|password|guest)\\s*=[^\n]*")).toUtf8()); // TODO: remove guest in future releases
        file.seek(0);

        if (file.resize(data.length()) && file.write(data) == data.length())
            check = true;

        fsync(file.handle());
        file.close();
    }

    if (check)
        return;

    logWarning << "Settings not stored, config file write error";
}

QString Controller::includeList(const QString &path, const QString &type, const QString &pattern)
{
    QList <QString> list = QDir(QString(m_frontend).append(path)).entryList({QString("*.").append(type)}, QDir::Files, QDir::Name), items;

    for (int i = 0; i < list.count(); i++)
        items.append(pattern.arg(QString(path).mid(1).append('/').append(list.at(i))));

    return items.join(QString("\n").append(QString(8, 0x20)));
}

QString Controller::ticketUser(const QString &ticket)
{
    auto it = m_tickets.find(ticket);
    QString user;

    if (it != m_tickets.end())
    {
        if (it.value().expire >= QDateTime::currentSecsSinceEpoch())
            user = it.value().user;

        m_tickets.erase(it);
    }

    return user;
}

QVariant Controller::clientProperty(QWebSocket *client, const char *name)
{
    for (int i = 0; i < m_sockets.count() && !client->parent(); i++) // unpatched qt doesn't set websocket parent
    {
        QTcpSocket *socket = m_sockets.at(i);

        if (client->peerAddress() != socket->peerAddress() || client->peerPort() != socket->peerPort())
            continue;

        client->setParent(socket);
    }

    return client->parent() ? client->parent()->property(name) : QVariant();
}

bool Controller::checkCode(const QString &secret, quint32 code)
{
    QByteArray key = QByteArray::fromHex(secret.toUtf8());
    qint64 count = QDateTime::currentSecsSinceEpoch() / 30;

    for (qint64 i = count - 1; i <= count + 1; i++)
    {
        qint64 value = qToBigEndian(i);
        QByteArray hash = QMessageAuthenticationCode::hash(QByteArray(reinterpret_cast <char*> (&value), sizeof(value)), key, QCryptographicHash::Sha1);

        if (code != (qFromBigEndian <quint32> (hash.constData() + (hash.at(19) & 0x0F)) & 0x7FFFFFFF) % 1000000)
            continue;

        return true;
    }

    return false;
}

void Controller::httpResponse(QTcpSocket *socket, quint16 code, const QMap <QString, QString> &headers, const QByteArray &response)
{
    QByteArray data;

    switch (code)
    {
       case 200: data = "HTTP/1.1 200 OK"; break;
       case 301: data = "HTTP/1.1 301 Moved Permanently"; break;
       case 404: data = "HTTP/1.1 404 Not Found"; break;
       case 405: data = "HTTP/1.1 405 Method Not Allowed"; break;
       case 500: data = "HTTP/1.1 500 Internal Server Error"; break;
    }

    for (auto it = headers.begin(); it != headers.end(); it++)
        data.append(QString("\r\n%1: %2").arg(it.key(), it.value()).toUtf8());

    socket->write(data.append("\r\nConnection: close\r\n\r\n").append(response));
    socket->close();
}

void Controller::fileResponse(QTcpSocket *socket, const QString &fileName)
{
    QFile file(QString(m_frontend).append(fileName));
    QMap <QString, QString> headers;
    QByteArray type, data;

    if (!file.exists())
    {
        httpResponse(socket, 404);
        return;
    }

    if (!file.open(QFile::ReadOnly))
    {
        httpResponse(socket, 500);
        return;
    }

    switch (m_types.indexOf(fileName.mid(fileName.lastIndexOf('.') + 1)))
    {
        case 0:  type = "text/css"; break;         // css
        case 1:  type = "text/javascript"; break;  // js
        case 2:  type = "application/json"; break; // json
        case 3:  type = "image/png"; break;        // png
        case 4:  type = "image/svg+xml"; break;    // svg
        case 5:  type = "font/woff2"; break;       // woff2
        default: type = "text/html"; break;
    }

    data = file.readAll();

    if (fileName == "/html/common/index.html" || fileName == "/html/account/login.html" || fileName == "/html/account/retry.html")
    {
        headers.insert("Cache-Control", "no-cache, no-store");
        data = (fileName == "/html/common/index.html" ? QString(data).arg(m_title, includeList("/plugin/css", "css", "<link rel=\"stylesheet\" href=\"%1\">"), includeList("/plugin/js", "js", "<script src=\"%1\"></script>"), SERVICE_VERSION, m_database->users().isEmpty() ? QString() : "<span id=\"account\"><i class=\"mdi-account\"></i> ACCOUNT</span><span id=\"logout\"><i class=\"mdi-logout\"></i> LOGOUT</span>").remove(QRegExp("\n[ ]+(?=\n)")) : QString(data).arg(m_title)).toUtf8();
    }

    headers.insert("Content-Type", type);
    headers.insert("Content-Length", QString::number(data.length()));

    httpResponse(socket, 200, headers, data);
    file.close();
}

void Controller::errorResponse(QWebSocket *client, const QString &message)
{
    client->sendTextMessage(QJsonDocument({{"topic", "error"}, {"message", message.isEmpty() ? "access denied" : message}}).toJson(QJsonDocument::Compact));
}

void Controller::eventResponse(QWebSocket *client, const QString &event, const QString &user)
{
    QJsonObject message = {{"event", event}};

    if (user != m_database->sessions().value(clientProperty(client, "token").toString()).user)
        message.insert("user", user);

    client->sendTextMessage(QJsonDocument({{"topic", "event"}, {"message", message}}).toJson(QJsonDocument::Compact));
}

void Controller::removeClient(QWebSocket *client)
{
    client->sendTextMessage(QJsonDocument(QJsonObject {{"topic", "logout"}}).toJson(QJsonDocument::Compact));
    client->deleteLater();
}

void Controller::closeSessions(const QString &user, const QString &token)
{
    QList <QString> list;

    for (auto it = m_database->sessions().begin(); it != m_database->sessions().end(); NULL)
    {
        if (it.key() != token && it.value().user == user)
        {
            list.append(it.key());
            it = m_database->sessions().erase(it);
            continue;
        }

        it++;
    }

    for (auto it = m_clients.begin(); it != m_clients.end(); it++)
    {
        if (!list.contains(clientProperty(it.key(), "token").toString()))
            continue;

        removeClient(it.key());
    }
}

void Controller::quit(void)
{
    m_webSocket->close();

    for (auto it = m_clients.begin(); it != m_clients.end(); it++)
        it.key()->deleteLater();

    HOMEd::quit();
}

void Controller::mqttConnected(void)
{
    for (auto it = m_clients.begin(); it != m_clients.end(); it++)
        for (int i = 0; i < it.value().count(); i++)
            mqttSubscribe(mqttTopic(it.value().at(i)));

    if (m_database->passive())
    {
        logWarning << "Running in passive mode";
        return;
    }

    mqttSubscribe(mqttTopic("command/web"));

    m_database->store();
    mqttPublishService();
}

void Controller::mqttDisconnected(void)
{
    m_messages.clear();
}

void Controller::mqttReceived(const QByteArray &message, const QMqttTopicName &topic)
{
    QString subTopic = topic.name().replace(0, mqttTopic().length(), QString());
    QJsonObject json = QJsonDocument::fromJson(message).object();

    if (subTopic == "command/web")
    {
        switch (static_cast <Command> (m_commands.keyToValue(json.value("action").toString().toUtf8().constData())))
        {
            case Command::restartService:
            {
                logWarning << "Restart request received...";
                mqttPublish(topic.name(), QJsonObject(), true);
                QCoreApplication::exit(EXIT_RESTART);
                break;
            }

            case Command::updateDashboards:
            {
                m_database->updateDasboards(json.value("data").toArray());
                m_database->store(true);
                break;
            }

            case Command::updateIcons:
            {
                m_database->updateIcons(json.value("data").toObject());
                m_database->store(true);
                break;
            }

            case Command::updateNames:
            {
                m_database->updateNames(json.value("data").toObject());
                m_database->store(true);
                break;
            }
        }
    }

    if (m_retained.contains(subTopic.split('/').value(0)))
        m_messages.insert(subTopic, message);

    for (auto it = m_clients.begin(); it != m_clients.end(); it++)
    {
        for (int i = 0; i < it.value().count(); i++)
        {
            const QString &item = it.value().at(i);

            if (item.endsWith('#') ? !subTopic.startsWith(item.mid(0, item.indexOf("#"))) : subTopic != item)
                continue;

            it.key()->sendTextMessage(QJsonDocument({{"topic", subTopic}, {"message", json.isEmpty() ? QJsonValue::Null : QJsonValue(json)}}).toJson(QJsonDocument::Compact));
            break;
        }
    }
}

void Controller::socketConnected(void)
{
    QTcpSocket *socket = m_tcpServer->nextPendingConnection();
    connect(socket, &QTcpSocket::disconnected, this, &Controller::socketDisconnected);
    connect(socket, &QTcpSocket::readyRead, this, &Controller::readyRead);
    m_sockets.append(socket);
}

void Controller::socketDisconnected(void)
{
    QTcpSocket *socket = reinterpret_cast <QTcpSocket*> (sender());
    m_sockets.removeAll(socket);
    socket->deleteLater();
}

void Controller::readyRead(void)
{
    QTcpSocket *socket = reinterpret_cast <QTcpSocket*> (sender());
    QByteArray request = socket->peek(socket->bytesAvailable()), method, url, content, token;
    QList <QString> list = QString(request).split("\r\n\r\n"), head = list.value(0).split("\r\n"), target = head.value(0).split(0x20), cookieList, itemList;
    QMap <QString, QString> headers, cookies, items;
    bool upgrade = false, guest = false;

    disconnect(socket, &QTcpSocket::readyRead, this, &Controller::readyRead);
    logDebug(m_debug) << "Request" << head.value(0) << "received from" << socket->peerAddress().toString();

    method = target.value(0).toUtf8();
    url = target.value(1).toUtf8();
    content = list.value(1).toUtf8();

    for (int i = 1; i < head.count(); i++)
    {
        int index = head.at(i).indexOf(':');

        if (index < 0)
            continue;

        headers.insert(head.at(i).mid(0, index).trimmed().toLower(), head.at(i).mid(index + 1).trimmed());
        logDebug(m_debug) << "Header received:" << head.at(i);
    }

    cookieList = headers.value("cookie").split(';');

    for (int i = 0; i < cookieList.count(); i++)
    {
        QList <QString> cookie = cookieList.at(i).split('=');

        if (cookie.count() < 2)
            continue;

        cookies.insert(cookie.value(0).trimmed(), cookie.value(1).trimmed());
        logDebug(m_debug) << "Cookie received:" << cookieList.at(i);
    }

    if (method == "POST")
    {
        socket->read(request.length());

        while (content.length() < headers.value("content-length").toInt() && socket->waitForReadyRead(REQUEST_TIMEOUT))
            content.append(socket->readAll());
    }

    itemList = QString(method == "GET" && url.contains('?') ? url.mid(url.indexOf('?') + 1) : content).split('&');

    for (int i = 0; i < itemList.count(); i++)
    {
        QList <QString> item = itemList.at(i).split('=');

        if (item.count() < 2)
            continue;

        items.insert(item.value(0), QUrl::fromPercentEncoding(item.value(1).replace('+', ' ').toUtf8()));
        logDebug(m_debug) << "Data received:" << itemList.at(i);
    }

    url = url.mid(0, url.indexOf('?'));
    token = cookies.value("homed-auth-token").toUtf8();
    upgrade = headers.value("upgrade") == "websocket";

    if (!m_database->users().isEmpty())
    {
        QString address = !headers.value("x-real-ip").isEmpty() ? headers.value("x-real-ip") : !headers.value("x-forwarded-for").isEmpty() ? headers.value("x-forwarded-for").split(',').value(0).trimmed() : socket->peerAddress().toString(), user;
        qint64 now = QDateTime::currentSecsSinceEpoch();
        auto it = m_database->sessions().find(token);

        if (address.startsWith("::ffff:"))
            address = address.mid(7);

        if (it != m_database->sessions().end())
            it.value().address = address;

        if (it != m_database->sessions().end() && it.value().timestamp + UPDATE_SESSION_INTERVAL < now)
        {
            if (it.value().timestamp + SESSION_MAX_AGE < now)
                m_database->sessions().erase(it);
            else
                it.value().timestamp = now;

            m_database->store(true, false);
        }

        user = upgrade && items.contains("ticket") ? ticketUser(items.value("ticket")) : m_database->sessions().value(token).user;

        if (!m_database->users().contains(user) && (upgrade || (url != "/manifest.json" && !url.startsWith("/css/") && !url.startsWith("/font/") && !url.startsWith("/img/"))))
        {
            if (m_retries.value(address) > now)
            {
                fileResponse(socket, "/html/account/retry.html");
                return;
            }

            if (method == "POST")
            {
                QString username = items.value("username"), password = items.value("password");
                auto it = m_database->users().find(username);

                if (it != m_database->users().end() && it.value().password == password && (it.value().secret.isEmpty() || checkCode(it.value().secret, QString(items.value("code")).remove(0x20).toInt())))
                {
                    logInfo << "User" << username << "successfully logged in, address:" << address;

                    if (items.value("ticket") == "true")
                    {
                        QByteArray ticket = m_database->randomData(32).toHex(), data = QJsonDocument(QJsonObject {{"ticket", QString(ticket)}}).toJson(QJsonDocument::Compact);
                        httpResponse(socket, 200, {{"Cache-Control", "no-cache, no-store"}, {"Content-Type", "application/json"}, {"Content-Length", QString::number(data.length())}}, data);
                        m_tickets.insert(ticket, {username, now + TICKET_MAX_AGE});
                    }
                    else
                    {
                        token = m_database->randomData(32).toHex();
                        httpResponse(socket, 301, {{"Location", QString(headers.value("x-ingress-path")).append('/')}, {"Cache-Control", "no-cache, no-store"}, {"Set-Cookie", QString("homed-auth-token=%1; path=/; max-age=%2; httponly; samesite=lax").arg(QString(token)).arg(COOKIE_MAX_AGE)}});
                        m_database->sessions().insert(token, {username, address, headers.value("user-agent"), now});
                        m_database->store(true, false);
                    }

                    return;
                }

                logWarning << "User" << (username.isEmpty() ? "(empty)" : username) << "login failed, address:" << address;
                m_retries.insert(address, now + LOGIN_RETRY_DELAY);
                fileResponse(socket, "/html/account/retry.html");
                return;
            }

            fileResponse(socket, "/html/account/login.html");
            return;
        }

        guest = !m_database->users().value(user).privileged;
    }

    if (url == "/logout" && method == "POST")
    {
        if (!guest && items.value("session") == "all")
        {
            m_tickets.clear();

            for (auto it = m_clients.begin(); it != m_clients.end(); it++)
                removeClient(it.key());

            m_database->sessions().clear();
            m_database->store(true, false);
        }

        if (m_database->sessions().remove(token))
        {
            for (auto it = m_clients.begin(); it != m_clients.end(); it++)
            {
                if (clientProperty(it.key(), "token").toString() != token)
                    continue;

                removeClient(it.key());
            }

            m_database->store(true, false);
        }

        httpResponse(socket, 301, {{"Location", QString(headers.value("x-ingress-path")).append('/')}, {"Cache-Control", "no-cache, no-store"}, {"Set-Cookie", "homed-auth-token=deleted; path=/; max-age=0"}});
        return;
    }

    if (method != "GET")
    {
        httpResponse(socket, 405);
        return;
    }

    if (upgrade)
    {
        socket->setProperty("token", token);
        socket->setProperty("guest", guest);
        m_webSocket->handleConnection(socket);
        return;
    }

    fileResponse(socket, url != "/" ? url : "/html/common/index.html");
}

void Controller::clientConnected(void)
{
    QWebSocket *client = m_webSocket->nextPendingConnection();

    connect(client, &QWebSocket::disconnected, this, &Controller::clientDisconnected);
    connect(client, &QWebSocket::textMessageReceived, this, &Controller::textMessageReceived);

    m_clients.insert(client, QList <QString> ());

    if (mqttStatus())
    {
        QJsonObject json = {{"guest", clientProperty(client, "guest").toBool()}};
        QString user = m_database->sessions().value(clientProperty(client, "token").toString()).user;

        if (!user.isEmpty())
        {
            json.insert("user", user);
            json.insert("secret", !m_database->users().value(user).secret.isEmpty());
        }

        client->sendTextMessage(QJsonDocument({{"topic", "setup"}, {"message", json}}).toJson(QJsonDocument::Compact));
        return;
    }

    errorResponse(client, "mqtt disconnected");
}

void Controller::clientDisconnected(void)
{
    QWebSocket *client = reinterpret_cast <QWebSocket*> (sender());
    m_clients.remove(client);
    client->deleteLater();
}

void Controller::textMessageReceived(const QString &message)
{
    QJsonObject json = QJsonDocument::fromJson(message.toUtf8()).object();
    QString action = json.value("action").toString(), topic = json.value("topic").toString(), token;
    auto it = m_clients.find(reinterpret_cast <QWebSocket*> (sender()));
    bool guest;

    if (it == m_clients.end())
        return;

    token = clientProperty(it.key(), "token").toString();
    guest = clientProperty(it.key(), "guest").toBool();

    if (action == "getUsers" || action == "addUser" || action == "removeUser" || action == "setPassword" || action == "enableSecret" || action == "disableSecret")
    {
        QString user = guest ? m_database->sessions().value(token).user : json.value("user").toString(), password = json.value("password").toString(), secret = json.value("secret").toString();
        QJsonArray array;

        if (!m_database->sessions().contains(token) || (guest && action != "setPassword" && action != "enableSecret" && action != "disableSecret"))
        {
            errorResponse(it.key());
            return;
        }

        if (action == "addUser" && !user.isEmpty() && !password.isEmpty())
        {
            bool check = !m_database->users().contains(user);

            if (check)
            {
                m_database->users().insert(user, {password, QString(), false});
                m_database->store(true, false);
            }

            eventResponse(it.key(), check ? "userAdded" : "nameDuplicate", user);
        }

        if (action == "removeUser" && m_database->users().contains(user))
        {
            if (m_database->users().value(user).privileged)
            {
                m_tickets.clear();

                for (auto it = m_clients.begin(); it != m_clients.end(); it++)
                    removeClient(it.key());

                m_database->users().clear();
                m_database->sessions().clear();
            }
            else
            {
                closeSessions(user);
                m_database->users().remove(user);
                eventResponse(it.key(), "userRemoved", user);
            }

            m_database->store(true, false);
        }

        if (action == "setPassword" && !password.isEmpty() && m_database->users().contains(user))
        {
            closeSessions(user, token);
            m_database->users().find(user).value().password = password;
            m_database->store(true, false);
            eventResponse(it.key(), "passwordSet", user);
        }

        if (action == "enableSecret" && !secret.isEmpty() && m_database->users().contains(user))
        {
            bool check = checkCode(secret, json.value("code").toInt());

            if (check)
            {
                closeSessions(user, token);
                m_database->users().find(user).value().secret = secret;
                m_database->store(true, false);
            }

            eventResponse(it.key(), check ? "secretEnabled" : "secretError", user);
        }

        if (action == "disableSecret" && m_database->users().contains(user))
        {
            m_database->users().find(user).value().secret.clear();
            m_database->store(true, false);
            eventResponse(it.key(), "secretDisabled", user);
        }

        if (guest || m_database->users().isEmpty())
            return;

        for (auto it = m_database->users().begin(); it != m_database->users().end(); it++)
            array.append(QJsonObject {{"user", it.key()}, {"secret", !it.value().secret.isEmpty()}});

        it.key()->sendTextMessage(QJsonDocument({{"topic", "users"}, {"message", array}}).toJson(QJsonDocument::Compact));
        return;
    }

    if (action == "getSessions" || action == "removeSession")
    {
        QJsonArray array;
        QString remove;

        if (!m_database->sessions().contains(token) || guest)
        {
            errorResponse(it.key());
            return;
        }

        for (auto it = m_database->sessions().begin(); it != m_database->sessions().end(); NULL)
        {
            QString hash = QCryptographicHash::hash(it.key().toUtf8(), QCryptographicHash::Md5).toHex();

            if (action == "removeSession" && it.key() != token && hash == json.value("session").toString())
            {
                remove = it.key();
                it = m_database->sessions().erase(it);
                continue;
            }

            array.append(QJsonObject {{"session", hash}, {"user", it.value().user}, {"address", it.value().address}, {"agent", it.value().agent}, {"current", it.key() == token}});
            it++;
        }

        if (!remove.isEmpty())
        {
            for (auto it = m_clients.begin(); it != m_clients.end(); it++)
            {
                if (clientProperty(it.key(), "token").toString() != remove)
                    continue;

                removeClient(it.key());
            }

            m_database->store(true, false);
        }

        it.key()->sendTextMessage(QJsonDocument({{"topic", "sessions"}, {"message", array}}).toJson(QJsonDocument::Compact));
        return;
    }

    if (topic.isEmpty())
        return;

    if (action == "subscribe")
    {
        QWebSocket* client = it.key();

        if (!it.value().contains(topic))
            it.value().append(topic);

        for (auto it = m_messages.begin(); it != m_messages.end(); it++)
        {
            if (topic.endsWith('#') ? !it.key().startsWith(topic.mid(0, topic.indexOf("#"))) : it.key() != topic)
                continue;

            client->sendTextMessage(QJsonDocument({{"topic", it.key()}, {"message", QJsonDocument::fromJson(it.value()).object()}}).toJson(QJsonDocument::Compact));
        }

        mqttSubscribe(mqttTopic(topic));
    }
    else if (action == "publish")
    {
        QJsonObject message = json.value("message").toObject();
        QString command = message.value("action").toString();

        if (guest && (topic.startsWith("command/") ? !command.startsWith("get") && command != "callScene" : !topic.startsWith("td/")))
        {
            errorResponse(it.key());
            return;
        }

        mqttPublish(mqttTopic(topic), message);
    }
    else if (action == "unsubscribe")
        it.value().removeAll(topic);
}

void Controller::pingClients(void)
{
    QList <QString> list;
    qint64 now = QDateTime::currentSecsSinceEpoch();

    for (auto it = m_clients.begin(); it != m_clients.end(); it++)
    {
        list.append(clientProperty(it.key(), "token").toString());
        it.key()->ping();
    }

    for (auto it = m_database->sessions().begin(); it != m_database->sessions().end(); NULL)
    {
        if (it.value().timestamp + SESSION_MAX_AGE < now)
        {
            it = m_database->sessions().erase(it);
            m_database->store(true, false);
            continue;
        }

        if (list.contains(it.key()) && it.value().timestamp + UPDATE_SESSION_INTERVAL < now)
        {
            it.value().timestamp = now;
            m_database->store(true, false);
        }

        it++;
    }

    for (auto it = m_tickets.begin(); it != m_tickets.end(); NULL)
    {
        if (now > it.value().expire)
        {
            it = m_tickets.erase(it);
            continue;
        }

        it++;
    }

    for (auto it = m_retries.begin(); it != m_retries.end(); NULL)
    {
        if (now > it.value())
        {
            it = m_retries.erase(it);
            continue;
        }

        it++;
    }
}
